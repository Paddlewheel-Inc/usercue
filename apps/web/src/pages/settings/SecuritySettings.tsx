import {
  EXTRA_CONFIRMATION_LABELS,
  EXTRA_CONFIRMATIONS,
  type ExtraConfirmation,
} from "@usercue/shared";
import { useState } from "react";
import { Select } from "../../components/Select";
import { SettingsText } from "../../components/SettingsText";
import { Checkbox, ErrorText } from "../../components/ui";
import {
  confirmChange,
  extraConfirmationChange,
  primaryOwnerChange,
  twoFactorChange,
} from "../../lib/confirmChange";
import { timeAgo } from "../../lib/format";
import {
  useDecideApproval,
  useSaveSecurity,
  useSecurity,
  useSetCoOwner,
  useTransferPrimaryOwner,
} from "../../lib/securityQueries";

export function SecuritySettings() {
  const { data, isLoading, error } = useSecurity();
  if (isLoading) return null;
  if (!data) return <ErrorText error={error} />;

  return (
    <div className="flex flex-col gap-10">
      <OwnerApproval data={data} />
      <TwoFactorRule data={data} />
      <ExtraConfirmations data={data} />
      <PasswordResets data={data} />
      <PrimaryOwner data={data} />
      <CoOwners data={data} />
    </div>
  );
}

type SecurityData = NonNullable<ReturnType<typeof useSecurity>["data"]>;

function OwnerNote({ data }: { data: SecurityData }) {
  if (data.isOwner) return null;
  return <p className="text-[12px] text-faint">Only an owner can change this.</p>;
}

function OwnerApproval({ data }: { data: SecurityData }) {
  const save = useSaveSecurity();
  const decide = useDecideApproval();
  return (
    <section className="flex flex-col gap-3">
      <div>
        <h2 className="text-[13px] font-medium">Owner approval</h2>
        <p className="mt-1 text-[12px] text-muted">
          When this is on, staff invites and roles with dashboard access from anyone who isn&apos;t
          an owner wait here until an owner approves them.
        </p>
      </div>
      <Checkbox
        checked={data.ownerApproval}
        disabled={!data.isOwner || save.isPending}
        onChange={(ownerApproval) => save.mutate({ ownerApproval })}
      >
        Owner approval for staff changes
      </Checkbox>
      <OwnerNote data={data} />
      <ErrorText error={save.error} />
      {data.isOwner && data.approvals.length > 0 && (
        <ul className="card">
          {data.approvals.map((request) => (
            <li
              key={request.id}
              className="flex flex-col gap-2 border-b px-3.5 py-3 last:border-0 sm:flex-row sm:items-center"
            >
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-medium">{request.summary}</p>
                <p className="mt-0.5 text-[12px] text-faint">
                  Asked by {request.requestedBy} {timeAgo(request.createdAt)}
                </p>
              </div>
              <div className="flex shrink-0 gap-1.5">
                <button
                  type="button"
                  className="btn-quiet h-7 px-2.5"
                  disabled={decide.isPending}
                  onClick={() => decide.mutate({ id: request.id, decision: "reject" })}
                >
                  Reject
                </button>
                <button
                  type="button"
                  className="btn-primary h-7 px-3"
                  disabled={decide.isPending}
                  onClick={() => decide.mutate({ id: request.id, decision: "approve" })}
                >
                  Approve
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {data.isOwner && data.approvals.length === 0 && data.ownerApproval && (
        <p className="text-[12px] text-faint">Nothing is waiting for approval.</p>
      )}
      <ErrorText error={decide.error} />
    </section>
  );
}

function TwoFactorRule({ data }: { data: SecurityData }) {
  const save = useSaveSecurity();
  return (
    <section className="flex flex-col gap-3">
      <div>
        <h2 className="text-[13px] font-medium">Two-factor sign-in</h2>
        <p className="mt-1 text-[12px] text-muted">
          Anyone with a password can turn on an authenticator app in Account. Turning it on,
          changing roles, inviting or removing staff, creating or changing API keys, deleting
          boards, handing over primary ownership, choosing co-owners, and approving requests ask for
          a fresh code, or the password when two-factor is off.
        </p>
      </div>
      <Checkbox
        checked={data.requireTwoFactorStaff}
        disabled={!data.isOwner || save.isPending}
        onChange={async (requireTwoFactorStaff) => {
          if (await confirmChange(twoFactorChange(requireTwoFactorStaff))) {
            save.mutate({ requireTwoFactorStaff });
          }
        }}
      >
        Require two-factor for staff
      </Checkbox>
      <p className="pl-7 text-[12px] leading-5 text-muted">
        Staff who sign in with a password must set it up before they can open the dashboard.
      </p>
      <OwnerNote data={data} />
      <ErrorText error={save.error} />
    </section>
  );
}

function ExtraConfirmations({ data }: { data: SecurityData }) {
  const save = useSaveSecurity();
  const toggle = async (key: ExtraConfirmation, on: boolean) => {
    if (!(await confirmChange(extraConfirmationChange(EXTRA_CONFIRMATION_LABELS[key], on)))) {
      return;
    }
    const next = on
      ? [...data.extraConfirmations, key]
      : data.extraConfirmations.filter((item) => item !== key);
    save.mutate({ extraConfirmations: next });
  };
  return (
    <section className="flex flex-col gap-3">
      <div>
        <h2 className="text-[13px] font-medium">Ask staff to confirm it&apos;s them before</h2>
        <p className="mt-1 text-[12px] text-muted">
          Staff enter their password, or a code when two-factor is on, at most once every 10
          minutes. These add to the actions listed above, which always ask. API keys are never
          asked. Changing this list asks you to confirm it&apos;s you.
        </p>
      </div>
      <div className="flex flex-col gap-2.5">
        {EXTRA_CONFIRMATIONS.map((key) => (
          <Checkbox
            key={key}
            checked={data.extraConfirmations.includes(key)}
            disabled={!data.isOwner || save.isPending}
            onChange={(on) => toggle(key, on)}
          >
            {EXTRA_CONFIRMATION_LABELS[key]}
          </Checkbox>
        ))}
      </div>
      <OwnerNote data={data} />
      <ErrorText error={save.error} />
    </section>
  );
}

function PasswordResets({ data }: { data: SecurityData }) {
  const save = useSaveSecurity();
  return (
    <section className="flex flex-col gap-3">
      <div>
        <h2 className="text-[13px] font-medium">Password resets</h2>
        <p className="mt-1 text-[12px] text-muted">
          <SettingsText
            text={
              data.emailEnabled
                ? "People can reset a forgotten password from the sign-in page. Links work once, for one hour."
                : "Email is off, so people can't reset a password themselves. Create a reset link for them from Settings, Users."
            }
          />
        </p>
      </div>
      <Checkbox
        checked={data.staffResetNeedsOwner}
        disabled={!data.isOwner || save.isPending}
        onChange={(staffResetNeedsOwner) => save.mutate({ staffResetNeedsOwner })}
      >
        Staff must ask an owner to reset their password
      </Checkbox>
      <OwnerNote data={data} />
      <ErrorText error={save.error} />
    </section>
  );
}

function PrimaryOwner({ data }: { data: SecurityData }) {
  const transfer = useTransferPrimaryOwner();
  const others = data.owners.filter(
    (owner) => owner.id !== data.primaryOwnerId && !owner.suspended,
  );
  const [target, setTarget] = useState("");
  const current = data.owners.find((owner) => owner.id === data.primaryOwnerId);

  return (
    <section className="flex flex-col gap-3">
      <div>
        <h2 className="text-[13px] font-medium">Primary owner</h2>
        <p className="mt-1 text-[12px] text-muted">
          The primary owner set up the workspace. Nobody else can change their roles, suspend them,
          or delete them.
        </p>
      </div>
      {current && (
        <p className="text-[13px]">
          {data.isPrimaryOwner
            ? "You are the primary owner."
            : `${current.name} is the primary owner.`}
        </p>
      )}
      {data.isPrimaryOwner && (
        <div className="flex flex-col gap-2">
          {others.length === 0 ? (
            <p className="text-[12px] text-muted">
              Give someone the Owner role to hand primary ownership to them.
            </p>
          ) : (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <Select
                label="New primary owner"
                value={target}
                options={[
                  { value: "", label: "Pick an owner" },
                  ...others.map((owner) => ({ value: String(owner.id), label: owner.name })),
                ]}
                onChange={setTarget}
              />
              <button
                type="button"
                className="btn-ghost shrink-0"
                disabled={!target || transfer.isPending}
                onClick={async () => {
                  const owner = others.find((item) => String(item.id) === target);
                  if (!owner) return;
                  if (await confirmChange(primaryOwnerChange(owner.name))) {
                    transfer.mutate(owner.id, { onSuccess: () => setTarget("") });
                  }
                }}
              >
                Transfer
              </button>
            </div>
          )}
          <ErrorText error={transfer.error} />
        </div>
      )}
    </section>
  );
}

function CoOwners({ data }: { data: SecurityData }) {
  const setCoOwner = useSetCoOwner();
  if (!data.isOwner) return null;
  const others = data.owners.filter(
    (owner) => owner.id !== data.primaryOwnerId && (!owner.suspended || owner.coOwner),
  );
  const chosen = others.filter((owner) => owner.coOwner);

  return (
    <section className="flex flex-col gap-3">
      <div>
        <h2 className="text-[13px] font-medium">Co-owners</h2>
        <p className="mt-1 text-[12px] text-muted">
          Other owners can't remove a co-owner. Only the primary owner can change their roles,
          suspend them, or delete them.
        </p>
      </div>
      {!data.isPrimaryOwner ? (
        <>
          <p className="text-[13px]">
            {chosen.length === 0
              ? "There are no co-owners."
              : chosen.map((owner) => owner.name).join(", ")}
          </p>
          <p className="text-[12px] text-faint">Only the primary owner can choose co-owners.</p>
        </>
      ) : others.length === 0 ? (
        <p className="text-[12px] text-muted">
          Give someone the Owner role to make them a co-owner.
        </p>
      ) : (
        <div className="flex flex-col gap-2.5">
          {others.map((owner) => (
            <Checkbox
              key={owner.id}
              checked={owner.coOwner}
              disabled={setCoOwner.isPending}
              onChange={(coOwner) => setCoOwner.mutate({ id: owner.id, coOwner })}
            >
              {owner.name}
              {owner.suspended && (
                <span className="ml-1.5 inline-flex h-4 items-center rounded-full bg-rose-500/10 px-1.5 text-[10px] font-medium text-rose-500">
                  Suspended
                </span>
              )}
            </Checkbox>
          ))}
        </div>
      )}
      <ErrorText error={setCoOwner.error} />
    </section>
  );
}
