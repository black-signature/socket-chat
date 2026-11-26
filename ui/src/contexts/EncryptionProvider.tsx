import type { PropsWithChildren } from "react";
import { EncryptionContext } from "./EncryptionContext";

export function EncryptionProvider({ children }: PropsWithChildren) {
  return (
    <EncryptionContext.Provider value={{}}>
      {children}
    </EncryptionContext.Provider>
  );
}
