import { createContext, useContext } from "react";

export interface TabletopLightingContextValue {
  scene: any;
  lighting: any;
}

const TabletopLightingContext = createContext<TabletopLightingContextValue>({
  scene: null,
  lighting: null,
});

export const TabletopLightingProvider = TabletopLightingContext.Provider;

export function useTabletopLighting(): TabletopLightingContextValue {
  return useContext(TabletopLightingContext);
}
