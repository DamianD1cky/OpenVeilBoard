import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  type ReactNode,
} from "react";

interface DismissEntry {
  id: string;
  priority: number;
  seq: number;
  onDismiss: () => void;
}

interface DismissStackController {
  register(id: string, priority: number, onDismiss: () => void): () => void;
  updateHandler(id: string, onDismiss: () => void): void;
}

const DismissStackContext = createContext<DismissStackController | null>(null);

export function DismissStackProvider({ children }: { children: ReactNode }) {
  const entriesRef = useRef<Map<string, DismissEntry>>(new Map());
  const seqRef = useRef(0);

  const controller = useMemo<DismissStackController>(
    () => ({
      register(id, priority, onDismiss) {
        const seq = ++seqRef.current;
        entriesRef.current.set(id, { id, priority, seq, onDismiss });
        return () => {
          const current = entriesRef.current.get(id);
          if (current && current.seq === seq) {
            entriesRef.current.delete(id);
          }
        };
      },
      updateHandler(id, onDismiss) {
        const current = entriesRef.current.get(id);
        if (current) {
          current.onDismiss = onDismiss;
        }
      },
    }),
    [],
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      let topEntry: DismissEntry | null = null;
      for (const entry of entriesRef.current.values()) {
        if (
          !topEntry ||
          entry.priority > topEntry.priority ||
          (entry.priority === topEntry.priority && entry.seq > topEntry.seq)
        ) {
          topEntry = entry;
        }
      }
      if (!topEntry) return;
      event.preventDefault();
      topEntry.onDismiss();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <DismissStackContext.Provider value={controller}>
      {children}
    </DismissStackContext.Provider>
  );
}

export function useHasDismissStackProvider(): boolean {
  return useContext(DismissStackContext) !== null;
}

export function useDismissStackEntry(
  id: string,
  priority: number,
  enabled: boolean,
  onDismiss: () => void,
): void {
  const controller = useContext(DismissStackContext);
  const handlerRef = useRef(onDismiss);
  handlerRef.current = onDismiss;

  useEffect(() => {
    if (!controller || !enabled) return;
    return controller.register(id, priority, () => handlerRef.current());
  }, [controller, id, priority, enabled]);

  useEffect(() => {
    if (!controller || !enabled) return;
    controller.updateHandler(id, () => handlerRef.current());
  }, [controller, id, enabled, onDismiss]);
}
