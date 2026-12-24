import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Panel } from "./common";
import { Button } from "./ui/button";

type ConfirmOptions = {
  title: string;
  description: string;
  confirmLabel?: string;
  danger?: boolean;
};
type Ask = (options: ConfirmOptions) => Promise<boolean>;
const ConfirmContext = createContext<Ask | null>(null);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [options, setOptions] = useState<ConfirmOptions>();
  const resolve = useRef<((accepted: boolean) => void) | null>(null);

  const ask: Ask = (next) =>
    new Promise((done) => {
      if (resolve.current) {
        done(false);
        return;
      }
      resolve.current = done;
      setOptions(next);
    });

  function finish(accepted: boolean) {
    const done = resolve.current;
    resolve.current = null;
    setOptions(undefined);
    done?.(accepted);
  }

  useEffect(() => () => resolve.current?.(false), []);

  return (
    <ConfirmContext.Provider value={ask}>
      {children}
      {options && (
        <Panel
          title={options.title}
          onClose={() => finish(false)}
          compact
          footer={
            <>
              <Button autoFocus variant="outline" onClick={() => finish(false)}>
                Quay lại
              </Button>
              <Button
                variant={options.danger ? "danger" : "default"}
                onClick={() => finish(true)}
              >
                {options.confirmLabel ?? "Xác nhận"}
              </Button>
            </>
          }
        >
          <p>{options.description}</p>
        </Panel>
      )}
    </ConfirmContext.Provider>
  );
}

export function useConfirm() {
  const ask = useContext(ConfirmContext);
  if (!ask) throw new Error("ConfirmProvider is missing.");
  return ask;
}
