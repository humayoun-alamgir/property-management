import { ActionForm, SubmitButton } from "@/components/client";
import { PERMISSIONS, type Permission } from "@/server/auth";
import type { ActionState } from "@/server/form";
import type { UserRecord } from "@/server/users";

export function UserForm({ action, user }: { action: (prev: ActionState, fd: FormData) => Promise<ActionState>; user: UserRecord | null }) {
  return (
    <ActionForm action={action} className="card narrow-form">
      <div className="field">
        <label htmlFor="un">Username *</label>
        <input id="un" name="username" defaultValue={user?.username ?? ""} required autoComplete="off" />
      </div>
      <div className="field">
        <label htmlFor="pw">Password {user ? "(leave blank to keep current)" : "*"}</label>
        <input id="pw" type="password" name="password" autoComplete="new-password" required={!user} minLength={6} />
      </div>
      <label className="check" style={{ paddingTop: 0 }}>
        <input type="checkbox" name="is_admin" value="1" defaultChecked={user?.is_admin === 1} /> Administrator (all permissions)
      </label>
      <label className="check">
        <input type="checkbox" name="active" value="1" defaultChecked={!user || user.active === 1} /> Active
      </label>
      <fieldset style={{ marginTop: 16 }}>
        <legend>Permissions</legend>
        <div className="perm-grid">
          {(Object.keys(PERMISSIONS) as Permission[]).map((p) => (
            <label key={p} className="check perm">
              <input type="checkbox" name="permissions" value={p} defaultChecked={user?.perms.includes(p) ?? false} /> {PERMISSIONS[p]}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="btn-row form-actions">
        <SubmitButton icon="save">Save</SubmitButton>
      </div>
    </ActionForm>
  );
}
