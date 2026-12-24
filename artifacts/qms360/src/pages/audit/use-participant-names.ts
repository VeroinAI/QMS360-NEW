import { useEffect, useRef } from "react";
import { auditUserLabel } from "./audit-user-label";

/** Component-local display history only: these names must never be offered as eligible choices. */
export function useParticipantNames(people: readonly { id: string; fullName: string; email?: string | null }[]) {
  const known = useRef(new Map<string, string>());
  useEffect(() => {
    for (const person of people) known.current.set(person.id, auditUserLabel(person.fullName, person.email));
  }, [people]);
  return (id: string) => {
    const person = people.find(person => person.id === id);
    return person ? auditUserLabel(person.fullName, person.email) : known.current.get(id);
  };
}
