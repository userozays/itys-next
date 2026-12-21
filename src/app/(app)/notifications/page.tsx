import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireAdmin } from "@/server/auth/context";
import { getDb } from "@/server/db/client";
import { listNotifications } from "@/server/notify/outbox";
import Link from "next/link";
import { listCompanies } from "@/server/services/companies";
import { getNotificationSettings } from "@/server/services/notification-settings";
import { NotificationActions, SettingsPanel } from "./notification-widgets";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("notifications"))("title") };
}

const statusVariant = { pending: "outline", sent: "secondary", failed: "destructive" } as const;

export default async function NotificationsPage() {
  const actor = await requireAdmin();
  const t = await getTranslations("notifications");
  const locale = await getLocale();
  const db = getDb();
  const values = getNotificationSettings(db, actor);
  const history = listNotifications(db, actor);
  const withOwn = listCompanies(db, actor).filter((c) => c.active && c.notifyEmails.length > 0);
  const dateTime = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <SettingsPanel values={values} />
      <Card>
        <CardHeader>
          <CardTitle>{t("companyRecipientsTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm">
          <p className="text-muted-foreground">{t("companyRecipientsHelp")}</p>
          {withOwn.length === 0 ? (
            <p>{t("companyRecipientsEmpty")}</p>
          ) : (
            <ul className="divide-y rounded-lg border" data-testid="company-recipients">
              {withOwn.map((c) => (
                <li key={c.id} className="flex flex-wrap justify-between gap-x-4 gap-y-0.5 px-3 py-1.5">
                  <span className="font-medium">{c.name}</span>
                  <span className="text-muted-foreground break-all">{c.notifyEmails.join(", ")}</span>
                </li>
              ))}
            </ul>
          )}
          <Link href="/companies" className="justify-self-start underline-offset-4 hover:underline">
            {t("companyRecipientsEdit")}
          </Link>
        </CardContent>
      </Card>
      <NotificationActions />
      <Card>
        <CardHeader>
          <CardTitle>{t("historyTitle")}</CardTitle>
        </CardHeader>
        <CardContent>
          {history.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("historyEmpty")}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("date")}</TableHead>
                  <TableHead>{t("channel")}</TableHead>
                  <TableHead>{t("subject")}</TableHead>
                  <TableHead>{t("status")}</TableHead>
                  <TableHead className="text-right">{t("attempts")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {history.map((n) => (
                  <TableRow key={n.id}>
                    <TableCell className="tabular-nums">{dateTime.format(new Date(n.createdAt * 1000))}</TableCell>
                    <TableCell>
                      {t(`channels.${n.channel}`)}
                      {n.recipients ? (
                        <span className="block max-w-56 truncate text-xs text-muted-foreground" title={n.recipients.join(", ")}>
                          → {n.recipients.join(", ")}
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell className="max-w-80">
                      <span className="block truncate">{n.subject}</span>
                      {n.status !== "sent" && n.lastError ? (
                        <span className="block truncate text-xs text-destructive">{n.lastError}</span>
                      ) : null}
                    </TableCell>
                    <TableCell>
                      <Badge variant={statusVariant[n.status]}>{t(`statuses.${n.status}`)}</Badge>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{n.attempts}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </>
  );
}
