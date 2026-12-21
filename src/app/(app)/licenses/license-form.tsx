"use client";

import { useTranslations } from "next-intl";
import Link from "next/link";
import { useRef, useState } from "react";
import { CheckField, Field, FormError, SelectField, TextareaField, useFormAction } from "@/components/form";
import { UnsavedChangesGuard } from "@/components/unsaved-changes";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { billingPeriods, currencies, licenseKinds, licenseTargets } from "@/server/db/schema";
import { saveLicenseAction } from "./actions";

export type LicenseFormValues = {
  id: number;
  name: string;
  vendor: string | null;
  seats: number | null;
  assignTo: string;
  /** Seats in use: then who it goes to cannot change. */
  usedSeats: number;
  hasKey: boolean;
  expiryDate: string | null;
  kind: string;
  billingPeriod: string | null;
  purchaseDate: string | null;
  /** Already formatted for the input, e.g. "1250,50". */
  cost: string;
  currency: string;
  notes: string | null;
};

export function LicenseForm({ license }: { license?: LicenseFormValues }) {
  const t = useTranslations();
  const { state, pending, onSubmit } = useFormAction(saveLicenseAction);
  const formRef = useRef<HTMLFormElement>(null);
  // The renewal period only means something for a subscription.
  const [kind, setKind] = useState(license?.kind ?? "subscription");

  return (
    <form ref={formRef} method="post" onSubmit={onSubmit} className="grid gap-4">
      <UnsavedChangesGuard form={formRef} />
      {license ? <input type="hidden" name="id" value={license.id} /> : null}
      <FormError state={state} />

      <Card>
        <CardHeader>
          <CardTitle>{t("licenses.sections.details")}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <Field name="name" label={t("licenses.name")} state={state} defaultValue={license?.name} required autoFocus={!license} />
          <Field name="vendor" label={t("licenses.vendor")} state={state} defaultValue={license?.vendor ?? ""} />
          <Field
            name="seats"
            label={t("licenses.seats")}
            hint={t("licenses.seatsHint")}
            state={state}
            defaultValue={license?.seats ?? ""}
            inputMode="numeric"
          />
          {license && license.usedSeats > 0 ? (
            <div className="grid gap-1.5">
              <span className="text-sm font-medium">{t("licenses.target")}</span>
              <input type="hidden" name="assignTo" value={license.assignTo} />
              <p className="flex h-8 items-center text-sm">{t(`licenses.targets.${license.assignTo}`)}</p>
              <p className="text-xs text-muted-foreground">{t("licenses.targetLocked")}</p>
            </div>
          ) : (
            <SelectField
              name="assignTo"
              label={t("licenses.target")}
              hint={t("licenses.targetHint")}
              state={state}
              defaultValue={license?.assignTo ?? "device"}
              options={licenseTargets.map((v) => ({ value: v, label: t(`licenses.targets.${v}`) }))}
            />
          )}
          <SelectField
            name="kind"
            label={t("licenses.kind")}
            state={state}
            defaultValue={kind}
            onValueChange={setKind}
            options={licenseKinds.map((k) => ({ value: k, label: t(`licenses.kinds.${k}`) }))}
          />
          {kind === "subscription" ? (
            <SelectField
              name="billingPeriod"
              label={t("licenses.billingPeriod")}
              state={state}
              defaultValue={license?.billingPeriod ?? "yearly"}
              options={billingPeriods.map((p) => ({ value: p, label: t(`licenses.periods.${p}`) }))}
            />
          ) : (
            <div className="hidden sm:block" />
          )}
          <Field name="purchaseDate" label={t("licenses.purchaseDate")} state={state} type="date" defaultValue={license?.purchaseDate ?? ""} />
          <Field
            name="expiryDate"
            label={t("licenses.expiryDate")}
            hint={t("licenses.expiryHint")}
            state={state}
            type="date"
            defaultValue={license?.expiryDate ?? ""}
          />
          <Field
            name="cost"
            label={t("licenses.cost")}
            hint={t("licenses.costHint")}
            state={state}
            defaultValue={license?.cost ?? ""}
            inputMode="decimal"
          />
          <SelectField
            name="currency"
            label={t("licenses.currency")}
            state={state}
            defaultValue={license?.currency ?? "TRY"}
            options={currencies.map((c) => ({ value: c, label: c }))}
          />
          <div className="sm:col-span-2">
            <TextareaField name="notes" label={t("licenses.notes")} state={state} defaultValue={license?.notes ?? ""} />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("licenses.sections.key")}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          <Field
            name="key"
            label={t("licenses.key")}
            hint={license?.hasKey ? t("licenses.keyKeepHint") : t("licenses.keyHint")}
            state={state}
            autoComplete="off"
            spellCheck={false}
            className="font-mono"
          />
          {license?.hasKey ? <CheckField name="clearKey" label={t("licenses.clearKey")} /> : null}
        </CardContent>
      </Card>

      <div className="flex justify-end gap-2">
        <Link href={license ? `/licenses/${license.id}` : "/licenses"} className={buttonVariants({ variant: "outline" })}>
          {t("common.cancel")}
        </Link>
        <Button type="submit" disabled={pending}>
          {pending ? t("common.saving") : t("common.save")}
        </Button>
      </div>
    </form>
  );
}
