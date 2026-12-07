import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { buttonVariants } from "@/components/ui/button";
import { getActiveCompany, requireActor } from "@/server/auth/context";
import { can } from "@/server/auth/permissions";
import { getDb } from "@/server/db/client";
import { officeMap } from "@/server/services/assets";
import { MapView } from "./map-view";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("map"))("title") };
}

export default async function MapPage({ searchParams }: PageProps<"/map">) {
  const actor = await requireActor();
  const t = await getTranslations();
  const company = await getActiveCompany(actor);
  if (!company) {
    return (
      <>
        <PageHeader title={t("map.title")} />
        <EmptyState title={t("noCompany.title")} description={t("noCompany.description")} />
      </>
    );
  }
  const { locations, devices } = officeMap(getDb(), actor, company.id);
  const view = (await searchParams).view === "office" ? "office" : "topology";

  return (
    <>
      <PageHeader title={t("map.title")} description={t("map.description", { company: company.name })} />
      {devices.length === 0 ? (
        <EmptyState
          title={t("map.empty")}
          action={
            can.editInventory(actor) ? (
              <Link href="/assets/new" className={buttonVariants()}>
                {t("dashboard.addFirst")}
              </Link>
            ) : null
          }
        />
      ) : (
        <MapView locations={locations} devices={devices} view={view} />
      )}
    </>
  );
}
