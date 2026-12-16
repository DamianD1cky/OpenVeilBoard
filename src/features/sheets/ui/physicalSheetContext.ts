import { createContext, createElement, useContext, type ReactNode } from "react";

const PhysicalSheetContext = createContext(false);

export function PhysicalSheetProvider({
  value = true,
  children,
}: {
  value?: boolean;
  children: ReactNode;
}) {
  return createElement(PhysicalSheetContext.Provider, { value }, children);
}

export function usePhysicalSheetMode(): boolean {
  return useContext(PhysicalSheetContext);
}
