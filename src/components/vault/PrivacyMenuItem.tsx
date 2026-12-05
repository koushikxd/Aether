import * as ContextMenu from "@radix-ui/react-context-menu";
import { LockIcon } from "../icons";
import { usePrivacyAction } from "./privacyAction";

interface PrivacyMenuItemProps {
  id: string;
  title: string;
  className: string;
}

export function PrivacyMenuItem({
  id,
  title,
  className,
}: PrivacyMenuItemProps) {
  const { label, run, detail } = usePrivacyAction(id, title);
  const icon = <LockIcon className="w-4 h-4 stroke-[1.6]" />;

  if (!run) {
    return (
      <ContextMenu.Item
        disabled
        className={`${className} items-start data-[disabled]:cursor-default data-[disabled]:hover:bg-transparent`}
      >
        {icon}
        <span className="flex flex-col opacity-50">
          {label}
          {detail && <span className="text-2xs text-text-muted">{detail}</span>}
        </span>
      </ContextMenu.Item>
    );
  }
  return (
    <ContextMenu.Item className={className} onSelect={run}>
      {icon}
      {label}
    </ContextMenu.Item>
  );
}
