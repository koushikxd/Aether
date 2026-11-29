import { shortcutCategories as categories } from "../../lib/shortcuts";
import { KeyCaps } from "../shortcuts/KeyboardKey";

export function ShortcutsSettingsSection() {
  return (
    <div className="space-y-8 pb-8">
      {categories.map((category, idx) => (
        <div key={category.title}>
          {idx > 0 && <div className="border-t border-border border-dashed" />}
          <section>
            <h2 className="text-xl font-medium pt-8 mb-4">{category.title}</h2>
            <div className="space-y-3">
              {category.rows.map((row) => (
                <div
                  key={row.id + row.caps.join("+")}
                  className="flex items-center justify-between gap-4"
                >
                  <span className="text-sm text-text font-medium">
                    {row.description}
                  </span>
                  <KeyCaps caps={row.caps} />
                </div>
              ))}
            </div>
          </section>
        </div>
      ))}
    </div>
  );
}
