import { useContext } from "react";
import { EventsContext } from "../contexts/EventsContext";

export const useEventsContext = () => {
  const context = useContext(EventsContext);

  if (!context) {
    throw new Error("useEventsContext must only be used inside EventsProvider");
  }

  return context;
};
