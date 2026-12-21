"use client";

import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { FormError, useFormAction } from "@/components/form";
import { useSafeCall } from "@/components/safe-call";
import { AssetPicker, type PickerGroup } from "@/components/asset-picker";
import { Button } from "@/components/ui/button";
import { TextSuggest } from "@/components/text-suggest";
import type { FormState } from "@/lib/form-state";
import {
  assignLicenseAction,
  assignPersonAction,
  revealLicenseKeyAction,
  unassignLicenseAction,
  unassignPersonAction,
} from "../actions";

/** Fetches the key only when asked, and forgets it again on "hide". */
export function KeyReveal({ licenseId }: { licenseId: number }) {
  const t = useTranslations();
  const [key, setKey] = useState<string | null>(null);
  const [error, setError] = useState<string>();
  const [copied, setCopied] = useState(false);
  const [pending, startTransition] = useTransition();
  const call = useSafeCall();

  if (key === null) {
    return (
      <div className="grid justify-items-start gap-2">
        <Button
          variant="outline"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              const result = await call(() => revealLicenseKeyAction(licenseId), (error) => ({ key: null, error }));
              setError(result.error);
              setKey(result.key);
            })
          }
        >
          {t("licenses.showKey")}
        </Button>
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="grid gap-2">
      <code data-testid="license-key" className="rounded-lg bg-muted px-3 py-2 font-mono text-sm break-all select-all">
        {key}
      </code>
      <div className="flex gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={async () => {
            await navigator.clipboard.writeText(key);
            setCopied(true);
          }}
        >
          {copied ? t("common.copied") : t("common.copy")}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            setKey(null);
            setCopied(false);
          }}
        >
          {t("common.hide")}
        </Button>
      </div>
    </div>
  );
}

export function AssignForm({
  licenseId,
  groups,
  seatsFull,
}: {
  licenseId: number;
  groups: PickerGroup[];
  seatsFull: boolean;
}) {
  const t = useTranslations("licenses");
  const { state, pending, onSubmit } = useFormAction(assignLicenseAction.bind(null, licenseId));
  const [chosen, setChosen] = useState<string | null>(null);

  if (seatsFull) return <p className="text-sm text-muted-foreground">{t("seatsFull")}</p>;
  if (groups.every((g) => g.items.length === 0)) return <p className="text-sm text-muted-foreground">{t("noFreeDevices")}</p>;

  return (
    <form method="post" onSubmit={onSubmit} className="grid gap-2">
      <FormError state={state} />
      <div className="flex gap-2">
        <AssetPicker
          // A fresh, empty picker after every assignment.
          key={groups.flatMap((g) => g.items.map((i) => i.value)).join(",")}
          name="assetId"
          groups={groups}
          ariaLabel={t("assignTo")}
          placeholder={t("chooseDevice")}
          emptyText={t("noMatch")}
          onValueChange={setChosen}
          className="flex-1"
        />
        <Button type="submit" disabled={pending || !chosen}>
          {t("assign")}
        </Button>
      </div>
    </form>
  );
}

/** Gives a seat of a per-person license to someone: type a name, or pick one already used in the company. */
export function PersonAssignForm({
  licenseId,
  people,
  seatsFull,
}: {
  licenseId: number;
  /** Names in the company not holding a seat yet. */
  people: string[];
  seatsFull: boolean;
}) {
  const t = useTranslations("licenses");
  const { state, pending, onSubmit } = useFormAction(assignPersonAction.bind(null, licenseId));
  if (seatsFull) return <p className="text-sm text-muted-foreground">{t("seatsFullPeople")}</p>;
  const error = state.fieldErrors?.person;
  return (
    <form method="post" onSubmit={onSubmit} className="grid gap-2">
      <FormError state={state} />
      <div className="flex gap-2">
        <div className="flex-1">
          <TextSuggest
            // A fresh, empty field after every assignment.
            key={people.join("|")}
            id="person"
            name="person"
            suggestions={people}
            invalid={Boolean(error)}
            describedBy={error ? "person-error" : undefined}
            placeholder={t("personPlaceholder")}
            ariaLabel={t("assignPerson")}
          />
        </div>
        <Button type="submit" disabled={pending}>
          {t("assign")}
        </Button>
      </div>
      {error ? (
        <p id="person-error" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </form>
  );
}

export function UnassignPersonButton({ licenseId, person }: { licenseId: number; person: string }) {
  return <RemoveButton name={person} remove={() => unassignPersonAction(licenseId, person)} />;
}

export function UnassignButton({ licenseId, assetId, name }: { licenseId: number; assetId: number; name: string }) {
  return <RemoveButton name={name} remove={() => unassignLicenseAction(licenseId, assetId)} />;
}

function RemoveButton({ name, remove }: { name: string; remove: () => Promise<FormState> }) {
  const t = useTranslations("licenses");
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string>();
  const call = useSafeCall();
  return (
    <span className="flex items-center gap-2">
      {error ? (
        <span role="alert" className="text-xs text-destructive">
          {error}
        </span>
      ) : null}
      <Button
      variant="ghost"
      size="icon-sm"
      disabled={pending}
      aria-label={t("unassign", { name })}
      title={t("unassign", { name })}
      onClick={() =>
        startTransition(async () => {
          const result = await call(remove, (message) => ({ error: message }));
          setError(result.error);
        })
      }
    >
      <X aria-hidden />
    </Button>
    </span>
  );
}
