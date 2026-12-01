// Keep client UI hints aligned with the server-side admin policy.
// Production retains its current administrator until deployment configuration is approved.
export const ADMIN_UID =
  process.env.NEXT_PUBLIC_TURTLE_ADMIN_UID ??
  "5226f8c2-84ca-4189-b2a1-3a569bd3205c";
