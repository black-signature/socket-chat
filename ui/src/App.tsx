import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { SignIn } from "./pages/SignIn";
import { AuthProvider } from "./contexts/AuthProvider";
import { useAuthContext } from "./hooks/useAuthContext";
import type { PropsWithChildren } from "react";

import { ChatPage } from "./pages/ChatPage";
import { EventsProvider } from "./contexts/EventsProvider";
import { EncryptionProvider } from "./contexts/EncryptionProvider";

import "./App.css";

function RequireAuth({ children }: PropsWithChildren) {
  const { isLoggedIn } = useAuthContext();

  return isLoggedIn ? children : <Navigate to="/signin" replace />;
}

function App() {
  return (
    <BrowserRouter>
      <EventsProvider>
        <AuthProvider>
          <EncryptionProvider>
            <Routes>
              <Route
                path="/"
                element={
                  <RequireAuth>
                    <ChatPage />
                  </RequireAuth>
                }
              />
              <Route path="/signin" element={<SignIn />} />
              <Route path="*" element={<Navigate to="/signin" replace />} />
            </Routes>
          </EncryptionProvider>
        </AuthProvider>
      </EventsProvider>
    </BrowserRouter>
  );
}

export default App;
