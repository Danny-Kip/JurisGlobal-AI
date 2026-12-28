export type Stage = "full" | "mfa_pending" | "mfa_setup";

export interface TokenResponse {
  access_token: string;
  token_type: string;
  stage: Stage;
}

export interface User {
  id: string;
  email: string;
  full_name: string;
  role: "lawyer" | "judge" | "prosecutor" | "researcher" | "admin";
  default_jurisdiction_code: string;
  permissions: string[];
  is_active: boolean;
  mfa_enabled: boolean;
}

export interface AuditEntry {
  id: number;
  user_id: string | null;
  action: string;
  resource_type: string | null;
  resource_id: string | null;
  ip_address: string | null;
  details: Record<string, unknown> | null;
  created_at: string;
}

export const ROLE_LABELS: Record<User["role"], string> = {
  lawyer: "Lawyer / Advocate",
  judge: "Judge / Magistrate",
  prosecutor: "Prosecutor",
  researcher: "Legal Researcher",
  admin: "Administrator",
};