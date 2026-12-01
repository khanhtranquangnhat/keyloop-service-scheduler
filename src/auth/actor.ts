export type Actor =
  | { role: 'customer'; customerId: string }
  | { role: 'staff'; staffId: string; dealershipId: string };

export type ActorRole = Actor['role'];

/** JWT claims (DEC-011). */
export interface TokenClaims {
  sub: string;
  role: ActorRole;
  dealershipId?: string;
}

export function actorFromClaims(claims: TokenClaims): Actor | null {
  if (claims.role === 'customer' && claims.sub) return { role: 'customer', customerId: claims.sub };
  if (claims.role === 'staff' && claims.sub && claims.dealershipId) {
    return { role: 'staff', staffId: claims.sub, dealershipId: claims.dealershipId };
  }
  return null;
}
