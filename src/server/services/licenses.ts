import { and, asc, eq, gte, isNotNull, lt, lte, sql } from "drizzle-orm";
import { addDaysIso, SOON_DAYS, todayIso, type ExpiryFilter } from "../../lib/dates";
import { assertCan, can } from "../auth/permissions";
import type { Actor } from "../auth/sessions";
import { decryptSecret, encryptSecret } from "../crypto/secrets";
import type { Db, DbOrTx } from "../db/client";
import {
  assets,
  licenseAssignments,
  licensePeople,
  licenses,
  type BillingPeriod,
  type Currency,
  type LicenseKind,
  type LicenseTarget,
} from "../db/schema";
import { AppError } from "../errors";
import { licenseBillingPeriod, type LicenseInput } from "../validation";
import { searchFold } from "../../lib/turkish";
import { trFold, trKey } from "../db/turkish-sql";
import { getAsset } from "./assets";
import { getCompany } from "./companies";

/** A license as shown to users: the key itself is never part of it. */
export type LicenseView = {
  id: number;
  companyId: number;
  name: string;
  vendor: string | null;
  seats: number | null;
  assignTo: LicenseTarget;
  /** Devices or people holding a seat. */
  usedSeats: number;
  hasKey: boolean;
  expiryDate: string | null;
  kind: LicenseKind;
  billingPeriod: BillingPeriod | null;
  purchaseDate: string | null;
  costMinor: number | null;
  currency: Currency;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
};

export type AssignedAsset = { id: number; tag: string; name: string };

const viewColumns = {
  id: licenses.id,
  companyId: licenses.companyId,
  name: licenses.name,
  vendor: licenses.vendor,
  seats: licenses.seats,
  assignTo: licenses.assignTo,
  // Table names are spelled out: Drizzle writes bare column names inside a raw
  // sub-select, and a bare "id" would be resolved against the wrong table.
  usedSeats: sql<number>`((select count(*) from license_assignments la where la.license_id = "licenses"."id")
    + (select count(*) from license_people lp where lp.license_id = "licenses"."id"))`,
  hasKey: sql<number>`${licenses.keyEncrypted} is not null`.mapWith(Boolean),
  expiryDate: licenses.expiryDate,
  kind: licenses.kind,
  billingPeriod: licenses.billingPeriod,
  purchaseDate: licenses.purchaseDate,
  costMinor: licenses.costMinor,
  currency: licenses.currency,
  notes: licenses.notes,
  createdAt: licenses.createdAt,
  updatedAt: licenses.updatedAt,
};

/** Costs are for admins only: for everyone else they are left out at the source. */
function forActor(actor: Actor) {
  const seesCosts = can.seeCosts(actor);
  return (row: LicenseView): LicenseView => (seesCosts ? row : { ...row, costMinor: null });
}

const escapeLike = (v: string) => v.replace(/[\\%_]/g, (c) => `\\${c}`);

export function listLicenses(
  db: Db,
  actor: Actor,
  companyId: number,
  q?: string,
  expiry?: ExpiryFilter,
  today: string = todayIso(),
): LicenseView[] {
  getCompany(db, actor, companyId);
  const term = q?.trim();
  const pattern = term ? `%${escapeLike(searchFold(term))}%` : null;
  return db
    .select(viewColumns)
    .from(licenses)
    .where(
      and(
        eq(licenses.companyId, companyId),
        pattern
          ? sql`(${trFold(licenses.name)} like ${pattern} escape '\\' or ${trFold(licenses.vendor)} like ${pattern} escape '\\')`
          : undefined,
        expiry === "soon"
          ? and(gte(licenses.expiryDate, today), lte(licenses.expiryDate, addDaysIso(today, SOON_DAYS)))
          : expiry === "expired"
            ? lt(licenses.expiryDate, today)
            : undefined,
      ),
    )
    .orderBy(trKey(licenses.name), asc(licenses.id))
    .all()
    .map(forActor(actor));
}

/** Loads a license only if the actor may access its company. */
export function getLicense(db: DbOrTx, actor: Actor, licenseId: number): LicenseView {
  const row = db.select(viewColumns).from(licenses).where(eq(licenses.id, licenseId)).get();
  if (!row) throw new AppError("notFound");
  getCompany(db, actor, row.companyId);
  return forActor(actor)(row);
}

function fields(input: LicenseInput) {
  return {
    name: input.name,
    vendor: input.vendor ?? null,
    seats: input.seats ?? null,
    assignTo: input.assignTo ?? "device",
    expiryDate: input.expiryDate ?? null,
    kind: input.kind ?? "subscription",
    billingPeriod: licenseBillingPeriod(input.kind ?? "subscription", input.billingPeriod),
    purchaseDate: input.purchaseDate ?? null,
    costMinor: input.cost ?? null,
    currency: input.currency,
    notes: input.notes ?? null,
  };
}

export function createLicense(db: Db, actor: Actor, companyId: number, input: LicenseInput): LicenseView {
  assertCan(can.manageLicenses(actor));
  getCompany(db, actor, companyId);
  const { id } = db
    .insert(licenses)
    .values({ ...fields(input), companyId, keyEncrypted: input.key ? encryptSecret(input.key) : null })
    .returning({ id: licenses.id })
    .get();
  return getLicense(db, actor, id);
}

export function updateLicense(db: Db, actor: Actor, licenseId: number, input: LicenseInput): LicenseView {
  assertCan(can.manageLicenses(actor));
  const current = getLicense(db, actor, licenseId);
  if (input.seats != null && input.seats < current.usedSeats) throw new AppError("seatsBelowUsage");
  // Seats already given out would end up on the wrong kind of holder.
  if ((input.assignTo ?? "device") !== current.assignTo && current.usedSeats > 0) throw new AppError("assignToInUse");
  // An empty key field means "leave the stored key alone".
  const keyChange = input.clearKey ? { keyEncrypted: null } : input.key ? { keyEncrypted: encryptSecret(input.key) } : {};
  db.update(licenses)
    .set({ ...fields(input), ...keyChange, updatedAt: sql`(datetime('now'))` })
    .where(eq(licenses.id, current.id))
    .run();
  return getLicense(db, actor, licenseId);
}

/** Admin only. Assignments go with it. */
export function deleteLicense(db: Db, actor: Actor, licenseId: number): void {
  if (actor.role !== "admin") throw new AppError("forbidden");
  const current = getLicense(db, actor, licenseId);
  db.delete(licenses).where(eq(licenses.id, current.id)).run();
}

/** Decrypts the product key for someone who may read keys and access the license's company. */
export function revealLicenseKey(db: Db, actor: Actor, licenseId: number): string | null {
  assertCan(can.seeLicenseKeys(actor));
  const current = getLicense(db, actor, licenseId);
  const row = db.select({ key: licenses.keyEncrypted }).from(licenses).where(eq(licenses.id, current.id)).get();
  return row?.key ? decryptSecret(row.key) : null;
}

export function listAssignedAssets(db: Db, actor: Actor, licenseId: number): AssignedAsset[] {
  const current = getLicense(db, actor, licenseId);
  return db
    .select({ id: assets.id, tag: assets.tag, name: assets.name })
    .from(licenseAssignments)
    .innerJoin(assets, eq(assets.id, licenseAssignments.assetId))
    .where(eq(licenseAssignments.licenseId, current.id))
    .orderBy(trKey(assets.name), asc(assets.id))
    .all();
}

/** Licenses in use on one device. */
export function listLicensesForAsset(db: Db, actor: Actor, assetId: number): LicenseView[] {
  const asset = getAsset(db, actor, assetId);
  return db
    .select(viewColumns)
    .from(licenseAssignments)
    .innerJoin(licenses, eq(licenses.id, licenseAssignments.licenseId))
    .where(eq(licenseAssignments.assetId, asset.id))
    .orderBy(trKey(licenses.name), asc(licenses.id))
    .all()
    .map(forActor(actor));
}

/** Puts a license on a device of the same company, if a seat is free. */
export function assignLicense(db: Db, actor: Actor, licenseId: number, assetId: number): void {
  assertCan(can.editInventory(actor));
  db.transaction((tx) => {
    const license = getLicense(tx, actor, licenseId);
    if (license.assignTo !== "device") throw new AppError("licenseForPeople");
    if (!assetId) throw new AppError("chooseAsset");
    const asset = tx
      .select({ id: assets.id, companyId: assets.companyId, status: assets.status })
      .from(assets)
      .where(eq(assets.id, assetId))
      .get();
    if (!asset || asset.companyId !== license.companyId) throw new AppError("invalidAsset");
    if (asset.status === "retired") throw new AppError("retiredAsset");

    const existing = tx
      .select({ assetId: licenseAssignments.assetId })
      .from(licenseAssignments)
      .where(and(eq(licenseAssignments.licenseId, license.id), eq(licenseAssignments.assetId, asset.id)))
      .get();
    if (existing) throw new AppError("alreadyAssigned");
    if (license.seats != null && license.usedSeats >= license.seats) throw new AppError("noSeats");

    tx.insert(licenseAssignments).values({ licenseId: license.id, assetId: asset.id }).run();
  });
}

export function unassignLicense(db: Db, actor: Actor, licenseId: number, assetId: number): void {
  assertCan(can.editInventory(actor));
  const license = getLicense(db, actor, licenseId);
  db.delete(licenseAssignments)
    .where(and(eq(licenseAssignments.licenseId, license.id), eq(licenseAssignments.assetId, assetId)))
    .run();
}

/** People holding a seat of a per-person license, by name. */
export function listAssignedPeople(db: Db, actor: Actor, licenseId: number): string[] {
  const current = getLicense(db, actor, licenseId);
  return db
    .select({ person: licensePeople.person })
    .from(licensePeople)
    .where(eq(licensePeople.licenseId, current.id))
    .orderBy(trKey(licensePeople.person))
    .all()
    .map((r) => r.person);
}

/**
 * Everyone named in the company: people devices are assigned to and people holding
 * a license seat. One spelling per person (the first met), for suggestions.
 */
export function listPeople(db: DbOrTx, actor: Actor, companyId: number): string[] {
  getCompany(db, actor, companyId);
  const fromAssets = db
    .selectDistinct({ name: assets.assignedTo })
    .from(assets)
    .where(and(eq(assets.companyId, companyId), isNotNull(assets.assignedTo)))
    .all();
  const fromLicenses = db
    .selectDistinct({ name: licensePeople.person })
    .from(licensePeople)
    .innerJoin(licenses, eq(licenses.id, licensePeople.licenseId))
    .where(eq(licenses.companyId, companyId))
    .all();
  const byKey = new Map<string, string>();
  for (const { name } of [...fromAssets, ...fromLicenses]) {
    const trimmed = name?.trim();
    if (trimmed && !byKey.has(searchFold(trimmed))) byKey.set(searchFold(trimmed), trimmed);
  }
  return [...byKey.values()].sort((a, b) => a.localeCompare(b, "tr"));
}

/**
 * Gives a seat of a per-person license to someone, by name. A name already used in
 * the company in another spelling ("ayse yilmaz" for "Ayşe Yılmaz") is stored in
 * that spelling, so the person and their devices stay linked.
 */
export function assignLicenseToPerson(db: Db, actor: Actor, licenseId: number, person: string): void {
  assertCan(can.editInventory(actor));
  db.transaction((tx) => {
    const license = getLicense(tx, actor, licenseId);
    if (license.assignTo !== "person") throw new AppError("licenseForDevices");
    const typed = person.trim();
    if (!typed) throw new AppError("choosePerson");
    const key = searchFold(typed);
    const name = listPeople(tx, actor, license.companyId).find((p) => searchFold(p) === key) ?? typed;
    const holders = tx
      .select({ person: licensePeople.person })
      .from(licensePeople)
      .where(eq(licensePeople.licenseId, license.id))
      .all();
    if (holders.some((h) => searchFold(h.person) === key)) throw new AppError("personAlreadyAssigned");
    if (license.seats != null && license.usedSeats >= license.seats) throw new AppError("noSeats");
    tx.insert(licensePeople).values({ licenseId: license.id, person: name }).run();
  });
}

export function unassignLicenseFromPerson(db: Db, actor: Actor, licenseId: number, person: string): void {
  assertCan(can.editInventory(actor));
  const license = getLicense(db, actor, licenseId);
  db.delete(licensePeople)
    .where(and(eq(licensePeople.licenseId, license.id), eq(licensePeople.person, person)))
    .run();
}

/** Per-person licenses someone holds, matched by name ignoring Turkish case and accents. */
export function listLicensesForPerson(db: Db, actor: Actor, companyId: number, person: string): LicenseView[] {
  getCompany(db, actor, companyId);
  const key = searchFold(person.trim());
  if (!key) return [];
  return db
    .select(viewColumns)
    .from(licensePeople)
    .innerJoin(licenses, eq(licenses.id, licensePeople.licenseId))
    .where(and(eq(licenses.companyId, companyId), sql`${trFold(licensePeople.person)} = ${key}`))
    .orderBy(trKey(licenses.name), asc(licenses.id))
    .all()
    .map(forActor(actor));
}

/** Amounts per currency, in minor units. Currencies are never added together. */
export type MoneyByCurrency = Partial<Record<Currency, number>>;

export type LicenseSummary = {
  count: number;
  /** Seats used and available, over licenses with a seat limit. */
  seatsUsed: number;
  seatsTotal: number;
  /** Licenses with no free seat left. */
  fullCount: number;
  /** Ending within SOON_DAYS (not yet ended). */
  endingSoon: number;
  /** What subscriptions cost per year: monthly × 12 plus yearly. */
  yearlySubscriptions: MoneyByCurrency;
  /** One-off prices of perpetual licenses. */
  perpetualPurchases: MoneyByCurrency;
};

/** License figures for the dashboard (QA Ö6). */
export function licenseSummary(db: Db, actor: Actor, companyId: number, today = todayIso()): LicenseSummary {
  const rows = listLicenses(db, actor, companyId);
  const soonLimit = addDaysIso(today, SOON_DAYS);
  const add = (into: MoneyByCurrency, currency: Currency, minor: number) => {
    into[currency] = (into[currency] ?? 0) + minor;
  };
  const summary: LicenseSummary = {
    count: rows.length,
    seatsUsed: 0,
    seatsTotal: 0,
    fullCount: 0,
    endingSoon: 0,
    yearlySubscriptions: {},
    perpetualPurchases: {},
  };
  for (const l of rows) {
    if (l.seats != null) {
      summary.seatsUsed += Math.min(l.usedSeats, l.seats);
      summary.seatsTotal += l.seats;
      if (l.usedSeats >= l.seats) summary.fullCount += 1;
    }
    if (l.expiryDate && l.expiryDate >= today && l.expiryDate <= soonLimit) summary.endingSoon += 1;
    if (l.costMinor == null) continue;
    if (l.kind === "perpetual") add(summary.perpetualPurchases, l.currency, l.costMinor);
    else add(summary.yearlySubscriptions, l.currency, l.billingPeriod === "monthly" ? l.costMinor * 12 : l.costMinor);
  }
  return summary;
}
