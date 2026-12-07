import { useState } from "react";
import { Select } from "../../components/Select";
import { ErrorText } from "../../components/ui";
import { useSecurity, useTransferPrimaryOwner } from "../../lib/securityQueries";

export function SecuritySettings() {
  const { data, isLoading } = useSecurity();
  if (isLoading || !data) return null;

  return (
    <div className="flex flex-col gap-10">
      <PrimaryOwner data={data} />
    </div>
  );
}

type SecurityData = NonNullable<ReturnType<typeof useSecurity>["data"]>;

function PrimaryOwner({ data }: { data: SecurityData }) {
  const transfer = useTransferPrimaryOwner();
  const others = data.owners.filter((owner) => owner.id !== data.primaryOwnerId);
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
                onClick={() => {
                  const owner = others.find((item) => String(item.id) === target);
                  if (!owner) return;
                  if (confirm(`Make ${owner.name} the primary owner? You stay an owner.`)) {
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
