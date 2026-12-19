import { createContext } from "react";

/** The place under the composer that shows its model picker; null keeps the picker inside. */
export const ComposerModelSlotContext = createContext<HTMLElement | null>(null);
