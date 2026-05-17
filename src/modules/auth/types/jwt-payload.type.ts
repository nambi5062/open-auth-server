export interface JwtPayload {
  sub: string;
  sid: string;
  roles: string[];
}

export interface AuthenticatedUser {
  id: string;
  sessionId: string;
  roles: string[];
}
