import { createContext } from "react";

export type UserDetails = { id: string; userName: string };

export type AuthContextValue = {
  isLoggedIn: boolean;
  sessionReady: boolean;
  busy: boolean;
  error?: string;
  userDetails?: UserDetails;
  initial?: string;
  login: (userName: string) => Promise<boolean>;
  logout: () => Promise<void>;
};

export const AuthContext = createContext<AuthContextValue | undefined>(
  undefined,
);
