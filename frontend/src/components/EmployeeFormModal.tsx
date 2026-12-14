import { useState, type FormEvent } from "react";
import { X } from "lucide-react";
import { pb } from "../lib/pb";
import { pbErrorMessage } from "../lib/errors";
import { ALL_ROLES, ROLE_LABELS, type Role, type UserRecord } from "../lib/types";

interface Props {
  existing?: UserRecord; // undefined = create
  lockCrm?: boolean; // CRM salesperson management: force & hide the crm role
  onClose: () => void;
  onSaved: () => void;
}

export default function EmployeeFormModal({ existing, lockCrm, onClose, onSaved }: Props) {
  const [fullName, setFullName] = useState(existing?.full_name ?? "");
  const [username, setUsername] = useState(existing?.username ?? "");
  const [password, setPassword] = useState("");
  const [roles, setRoles] = useState<Role[]>(existing?.roles ?? (lockCrm ? ["crm"] : []));
  const [position, setPosition] = useState(existing?.position ?? "");
  const [whatsapp, setWhatsapp] = useState(existing?.whatsapp_number ?? "");
  const [email, setEmail] = useState(existing?.email ?? "");
  const [active, setActive] = useState(existing?.active ?? true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const toggleRole = (role: Role) =>
    setRoles((prev) => (prev.includes(role) ? prev.filter((r) => r !== role) : [...prev, role]));

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    if (roles.length === 0) {
      setError("Pick at least one role.");
      return;
    }
    if (!existing && password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    if (existing && password && password.length < 8) {
      setError("New password must be at least 8 characters (leave blank to keep current).");
      return;
    }

    setBusy(true);
    try {
      const data: Record<string, unknown> = {
        full_name: fullName.trim(),
        username: username.trim().toLowerCase(),
        roles,
        position: position.trim(),
        whatsapp_number: whatsapp.trim(),
        email: email.trim(),
        active,
      };
      // The admin-typed value IS the password — no forced reset (manageRule).
      if (password) {
        data.password = password;
        data.passwordConfirm = password;
      }
      if (existing) {
        await pb.collection("users").update(existing.id, data);
      } else {
        await pb.collection("users").create(data);
      }
      onSaved();
    } catch (err) {
      setError(pbErrorMessage(err, "Could not save the employee."));
    } finally {
      setBusy(false);
    }
  };

  const inputCls =
    "w-full rounded-md border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100";

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 sm:pt-16">
      <div className="w-full max-w-lg rounded-xl bg-surface shadow-xl">
        <div className="flex items-center justify-between border-b border-neutral-200 px-5 py-3.5">
          <h2 className="font-display text-base font-semibold">
            {existing ? `Edit ${existing.full_name}` : lockCrm ? "Add salesperson" : "Add employee"}
          </h2>
          <button onClick={onClose} className="rounded-md p-1 text-neutral-400 hover:bg-neutral-100">
            <X className="size-4" />
          </button>
        </div>

        <form onSubmit={onSubmit} className="space-y-4 px-5 py-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-medium">Full name *</label>
              <input value={fullName} onChange={(e) => setFullName(e.target.value)} required className={inputCls} />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium">Position</label>
              <input
                value={position}
                onChange={(e) => setPosition(e.target.value)}
                placeholder="Sr. Video Editor"
                className={inputCls}
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium">Username *</label>
              <input
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
                pattern="[a-z0-9._\-]{3,30}"
                title="3–30 chars: lowercase letters, digits, dots, dashes, underscores"
                className={inputCls}
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium">
                {existing ? "New password" : "Password *"}
              </label>
              <input
                type="text"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={existing ? "Leave blank to keep current" : "Min. 8 characters"}
                autoComplete="off"
                className={inputCls}
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium">WhatsApp number</label>
              <input
                value={whatsapp}
                onChange={(e) => setWhatsapp(e.target.value)}
                placeholder="+919876543210"
                className={inputCls}
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium">Email</label>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} />
            </div>
          </div>

          {lockCrm ? (
            <div>
              <span className="mb-1.5 block text-sm font-medium">Role</span>
              <span className="inline-flex items-center rounded-md border border-brand-300 bg-brand-50 px-2.5 py-1.5 text-sm text-brand-800">
                {ROLE_LABELS.crm}
              </span>
            </div>
          ) : (
            <div>
              <span className="mb-1.5 block text-sm font-medium">Roles *</span>
              <div className="grid grid-cols-2 gap-1.5">
                {ALL_ROLES.map((role) => (
                  <label
                    key={role}
                    className={`flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-1.5 text-sm ${
                      roles.includes(role)
                        ? "border-brand-300 bg-brand-50 text-brand-800"
                        : "border-neutral-200 text-neutral-600 hover:bg-neutral-50"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={roles.includes(role)}
                      onChange={() => toggleRole(role)}
                      className="accent-brand-500"
                    />
                    {ROLE_LABELS[role]}
                  </label>
                ))}
              </div>
            </div>
          )}

          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={active}
              onChange={(e) => setActive(e.target.checked)}
              className="accent-brand-500"
            />
            Active — can log in
          </label>

          {error && (
            <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </p>
          )}

          <div className="flex justify-end gap-2 border-t border-neutral-200 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-neutral-300 px-4 py-2 text-sm font-medium hover:bg-neutral-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-md bg-brand-500 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-60"
            >
              {busy ? "Saving…" : existing ? "Save changes" : "Create employee"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
