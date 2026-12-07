import { LockIcon } from "../icons";
import type { MenuKit } from "../ui/menu";
import { usePrivacyAction } from "./privacyAction";

interface PrivacyMenuItemProps {
  kit: MenuKit;
  id: string;
  title: string;
  className: string;
}

export function PrivacyMenuItem({
  kit,
  id,
  title,
  className,
}: PrivacyMenuItemProps) {
  const { label, run, detail } = usePrivacyAction(id, title);
  const icon = <LockIcon className="w-4 h-4 stroke-[1.6]" />;

  if (!run) {
    return (
      <kit.Item disabled className={`${className} items-start`}>
        {icon}
        <span className="flex flex-col">
          {label}
          {detail && <span className="text-2xs text-text-muted">{detail}</span>}
        </span>
      </kit.Item>
    );
  }
  return (
    <kit.Item className={className} onSelect={run}>
      {icon}
      {label}
    </kit.Item>
  );
}
