import { describe, expect, it } from "vitest";
import { AppError } from "../errors";
import { addCompany, addUser, assetInput, testDb } from "../testing/fixtures";
import type { LicenseInput } from "../validation";
import { createAsset } from "./assets";
import {
  assignLicense,
  assignLicenseToPerson,
  createLicense,
  deleteLicense,
  getLicense,
  listAssignedPeople,
  listLicensesForPerson,
  listPeople,
  unassignLicenseFromPerson,
  updateLicense,
} from "./licenses";

const input = (o: Partial<LicenseInput> = {}): LicenseInput => ({ name: "Microsoft 365", currency: "TRY", assignTo: "person", ...o });

async function world() {
  const db = testDb();
  const a = addCompany(db, "A");
  const b = addCompany(db, "B");
  const admin = await addUser(db, "admin", "admin");
  const techA = await addUser(db, "tech-a", "technician", { companyIds: [a] });
  const viewer = await addUser(db, "viewer", "viewer", { companyIds: [a] });
  const pcA = createAsset(db, admin, a, assetInput({ name: "A-PC", assignedTo: "Ayşe Yılmaz" }));
  createAsset(db, admin, b, assetInput({ name: "B-PC", assignedTo: "Bora Bey" }));
  return { db, a, b, admin, techA, viewer, pcA };
}

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e instanceof AppError ? e.code : String(e);
  }
  return null;
};

describe("per-person licenses (QA Ö5)", () => {
  it("gives seats to people by name and counts them", async () => {
    const { db, a, admin, techA } = await world();
    const license = createLicense(db, admin, a, input({ seats: 2 }));
    assignLicenseToPerson(db, techA, license.id, "Ayşe Yılmaz");
    assignLicenseToPerson(db, techA, license.id, "  Mert Can ");
    expect(listAssignedPeople(db, techA, license.id)).toEqual(["Ayşe Yılmaz", "Mert Can"]);
    expect(getLicense(db, techA, license.id).usedSeats).toBe(2);
    expect(code(() => assignLicenseToPerson(db, techA, license.id, "Zeynep"))).toBe("noSeats");
  });

  it("keeps one spelling per person and refuses the same person twice", async () => {
    const { db, a, admin } = await world();
    const license = createLicense(db, admin, a, input());
    // Typed differently from the device's assigned person: stored as on the device.
    assignLicenseToPerson(db, admin, license.id, "ayse yilmaz");
    expect(listAssignedPeople(db, admin, license.id)).toEqual(["Ayşe Yılmaz"]);
    expect(code(() => assignLicenseToPerson(db, admin, license.id, "AYŞE YILMAZ"))).toBe("personAlreadyAssigned");
    expect(code(() => assignLicenseToPerson(db, admin, license.id, "   "))).toBe("choosePerson");
  });

  it("a license goes to devices or to people, never both", async () => {
    const { db, a, admin, pcA } = await world();
    const forPeople = createLicense(db, admin, a, input());
    const forDevices = createLicense(db, admin, a, input({ name: "Windows", assignTo: "device" }));
    expect(code(() => assignLicense(db, admin, forPeople.id, pcA.id))).toBe("licenseForPeople");
    expect(code(() => assignLicenseToPerson(db, admin, forDevices.id, "Ayşe Yılmaz"))).toBe("licenseForDevices");
    // Existing licenses and those made without saying stay per device.
    expect(createLicense(db, admin, a, { name: "Eski", currency: "TRY" }).assignTo).toBe("device");
  });

  it("who it goes to cannot change while seats are in use", async () => {
    const { db, a, admin } = await world();
    const license = createLicense(db, admin, a, input());
    assignLicenseToPerson(db, admin, license.id, "Mert Can");
    expect(code(() => updateLicense(db, admin, license.id, input({ assignTo: "device" })))).toBe("assignToInUse");
    unassignLicenseFromPerson(db, admin, license.id, "Mert Can");
    expect(updateLicense(db, admin, license.id, input({ assignTo: "device" })).assignTo).toBe("device");
  });

  it("suggests people from devices and licenses of the same company only", async () => {
    const { db, a, b, admin } = await world();
    const license = createLicense(db, admin, a, input());
    assignLicenseToPerson(db, admin, license.id, "Mert Can");
    expect(listPeople(db, admin, a)).toEqual(["Ayşe Yılmaz", "Mert Can"]);
    expect(listPeople(db, admin, b)).toEqual(["Bora Bey"]);
  });

  it("lists a person's licenses on their device, matched without case or accents", async () => {
    const { db, a, b, admin } = await world();
    const license = createLicense(db, admin, a, input());
    assignLicenseToPerson(db, admin, license.id, "Ayşe Yılmaz");
    expect(listLicensesForPerson(db, admin, a, "AYSE YILMAZ").map((l) => l.id)).toEqual([license.id]);
    expect(listLicensesForPerson(db, admin, b, "Ayşe Yılmaz")).toEqual([]);
  });

  it("keeps companies apart and leaves viewers read-only; deleting the license removes its people", async () => {
    const { db, a, b, admin, techA, viewer } = await world();
    const other = createLicense(db, admin, b, input());
    expect(code(() => assignLicenseToPerson(db, techA, other.id, "Bora Bey"))).toBe("notFound");
    expect(code(() => listPeople(db, techA, b))).toBe("notFound");

    const license = createLicense(db, admin, a, input());
    expect(code(() => assignLicenseToPerson(db, viewer, license.id, "Mert Can"))).toBe("forbidden");
    assignLicenseToPerson(db, techA, license.id, "Mert Can");
    expect(code(() => unassignLicenseFromPerson(db, viewer, license.id, "Mert Can"))).toBe("forbidden");

    deleteLicense(db, admin, license.id);
    expect(listPeople(db, admin, a)).toEqual(["Ayşe Yılmaz"]);
  });
});
