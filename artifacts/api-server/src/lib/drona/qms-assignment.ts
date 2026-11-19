import { sql } from "drizzle-orm";

/** Assignment-level entitlement. Both discovery and scoped provisioning query
 * public.user_role_mapping as a, using the deployment's configured module. */
export function dronaQmsAssignment(moduleValue: string) {
  return sql`EXISTS (
    SELECT 1 FROM jsonb_array_elements_text(
      CASE WHEN jsonb_typeof(to_jsonb(a.modules)) = 'array'
        THEN to_jsonb(a.modules) ELSE '[]'::jsonb END
    ) AS assigned(value) WHERE lower(btrim(assigned.value)) = lower(${moduleValue})
  )`;
}
