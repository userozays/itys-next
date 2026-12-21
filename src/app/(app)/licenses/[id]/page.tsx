import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import Link from "next/link";
import type { ReactNode } from "react";
import { LicenseExpiryBadge } from "@/components/asset-badges";
import { ConfirmDelete } from "@/components/confirm-delete";
import { OtherCompanyNotice } from "@/components/other-company-notice";
import { BackToList } from "@/components/list-memory";
import { SeatUsage } from "@/components/seat-usage";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDate, todayIso } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { requireActor } from "@/server/auth/context";
import { can } from "@/server/auth/permissions";
import { getDb } from "@/server/db/client";
import { listAssetOptions } from "@/server/services/assets";
import { searchFold } from "@/lib/turkish";
import { listAssignedAssets, listAssignedPeople, listPeople } from "@/server/services/licenses";
import { deleteLicenseAction } from "../actions";
import { AssignForm, KeyReveal, PersonAssignForm, UnassignButton, UnassignPersonButton } from "./license-widgets";
import { loadLicense } from "./load";

const COMPUTER_TYPES = new Set(["computer", "laptop", "server"]);

export async function generateMetadata({ params }: PageProps<"/licenses/[id]">): Promise<Metadata> {
  return { title: loadLicense(await requireActor(), (await params).id).name };
}

function Item({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm break-words">{children || "—"}</dd>
    </div>
  );
}

export default async function LicensePage({ params }: PageProps<"/licenses/[id]">) {
  const actor = await requireActor();
  const license = loadLicense(actor, (await params).id);
  const t = await getTranslations();
  const locale = await getLocale();
  const db = getDb();
  const forPeople = license.assignTo === "person";
  const assigned = forPeople ? [] : listAssignedAssets(db, actor, license.id);
  const assignedIds = new Set(assigned.map((a) => a.id));
  const free = forPeople ? [] : listAssetOptions(db, actor, license.companyId).filter((a) => !assignedIds.has(a.id));
  const holders = forPeople ? listAssignedPeople(db, actor, license.id) : [];
  const holderKeys = new Set(holders.map(searchFold));
  const otherPeople = forPeople ? listPeople(db, actor, license.companyId).filter((p) => !holderKeys.has(searchFold(p))) : [];
  // Software licenses mostly go on computers, so those come first; the rest stay reachable.
  const isComputer = (type: string) => COMPUTER_TYPES.has(type);
  const toItem = (a: (typeof free)[number]) => ({ value: String(a.id), label: `${a.name} (${a.tag})` });
  const groups = [
    { value: t("licenses.groupComputers"), items: free.filter((a) => isComputer(a.type)).map(toItem) },
    { value: t("licenses.groupOther"), items: free.filter((a) => !isComputer(a.type)).map(toItem) },
  ];
  const seatsFull = license.seats != null && license.usedSeats >= license.seats;
  const canAssign = can.editInventory(actor);
  const canManage = can.manageLicenses(actor);

  return (
    <>
      <OtherCompanyNotice actor={actor} companyId={license.companyId} />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="grid gap-1.5">
          <BackToList list="licenses" fallback="/licenses" className="text-sm text-muted-foreground underline-offset-4 hover:underline">
            ← {t("licenses.title")}
          </BackToList>
          <h1 className="font-heading text-xl font-semibold tracking-tight">{license.name}</h1>
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            {license.vendor ? <span>{license.vendor}</span> : null}
            <LicenseExpiryBadge end={license.expiryDate} today={todayIso()} />
          </div>
        </div>
        <div className="flex gap-2">
          {canManage ? (
            <Link href={`/licenses/${license.id}/edit`} className={buttonVariants({ variant: "outline" })}>
              {t("common.edit")}
            </Link>
          ) : null}
          {actor.role === "admin" ? (
            <ConfirmDelete
              title={t("licenses.deleteTitle")}
              description={t("licenses.deleteDescription", { name: license.name })}
              action={deleteLicenseAction.bind(null, license.id)}
              trigger={<Button variant="destructive">{t("common.delete")}</Button>}
            />
          ) : null}
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{t("licenses.sections.details")}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4">
            <dl className="grid grid-cols-2 gap-4">
              <Item label={t("licenses.seatsUsage")}>
                <SeatUsage used={license.usedSeats} seats={license.seats} target={license.assignTo} />
              </Item>
              <Item label={t("licenses.target")}>{t(`licenses.targets.${license.assignTo}`)}</Item>
              <Item label={t("licenses.expiryDate")}>
                {license.expiryDate ? formatDate(license.expiryDate, locale) : t("licenses.perpetual")}
              </Item>
              <Item label={t("licenses.kind")}>
                {t(`licenses.kinds.${license.kind}`)}
                {license.billingPeriod ? ` · ${t(`licenses.periods.${license.billingPeriod}`)}` : null}
              </Item>
              <Item label={t("licenses.purchaseDate")}>{license.purchaseDate ? formatDate(license.purchaseDate, locale) : null}</Item>
              {can.seeCosts(actor) ? (
                <Item label={t("licenses.cost")}>
                  {license.costMinor === null
                    ? null
                    : `${formatMoney(license.costMinor, license.currency, locale)}${license.billingPeriod ? ` ${t(`licenses.per.${license.billingPeriod}`)}` : ""}`}
                </Item>
              ) : null}
              <Item label={t("assets.updatedAt")}>{formatDate(license.updatedAt, locale)}</Item>
            </dl>
            {license.notes ? <p className="border-t pt-4 text-sm whitespace-pre-wrap">{license.notes}</p> : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t("licenses.sections.key")}</CardTitle>
          </CardHeader>
          <CardContent>
            {license.hasKey && can.seeLicenseKeys(actor) ? (
              <KeyReveal licenseId={license.id} />
            ) : license.hasKey ? (
              <p className="text-sm text-muted-foreground">{t("licenses.keyNotAllowed")}</p>
            ) : (
              <p className="text-sm text-muted-foreground">{t("licenses.noKey")}</p>
            )}
          </CardContent>
        </Card>

        <Card className="md:col-span-2">
          <CardHeader>
            <CardTitle>{t(forPeople ? "licenses.sections.people" : "licenses.sections.devices")}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4">
            {forPeople ? (
              <>
                {holders.length === 0 ? (
                  <p className="text-sm text-muted-foreground">{t("licenses.noPeople")}</p>
                ) : (
                  <ul className="divide-y rounded-lg border">
                    {holders.map((person) => (
                      <li key={person} className="flex items-center justify-between gap-2 px-3 py-1.5">
                        <Link
                          href={`/assets?q=${encodeURIComponent(person)}`}
                          className="min-w-0 truncate text-sm underline-offset-4 hover:underline"
                        >
                          {person}
                        </Link>
                        {canAssign ? <UnassignPersonButton licenseId={license.id} person={person} /> : null}
                      </li>
                    ))}
                  </ul>
                )}
                {canAssign ? <PersonAssignForm licenseId={license.id} people={otherPeople} seatsFull={seatsFull} /> : null}
              </>
            ) : assigned.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("licenses.noDevices")}</p>
            ) : (
              <ul className="divide-y rounded-lg border">
                {assigned.map((a) => (
                  <li key={a.id} className="flex items-center justify-between gap-2 px-3 py-1.5">
                    <Link href={`/assets/${a.id}`} className="min-w-0 truncate text-sm underline-offset-4 hover:underline">
                      {a.name} <span className="font-mono text-xs text-muted-foreground">{a.tag}</span>
                    </Link>
                    {canAssign ? <UnassignButton licenseId={license.id} assetId={a.id} name={a.name} /> : null}
                  </li>
                ))}
              </ul>
            )}
            {canAssign && !forPeople ? <AssignForm licenseId={license.id} groups={groups} seatsFull={seatsFull} /> : null}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
