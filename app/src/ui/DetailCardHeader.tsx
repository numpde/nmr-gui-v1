import type { ReactNode } from "react";

import "./detail-card.css";

export function DetailCardHeader({
  accessory,
  actions,
  children
}: Readonly<{
  accessory?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}>) {
  const hasAccessory = accessory !== undefined && accessory !== null;
  const hasActions = actions !== undefined && actions !== null;
  return <div className="detail-card-header">
    <div className="detail-card-header__primary">{children}</div>
    {!hasAccessory && !hasActions ? null : (
      <div className="detail-card-header__accessories">
        {accessory}
        {!hasActions ? null : (
          <DetailCardActions>{actions}</DetailCardActions>
        )}
      </div>
    )}
  </div>;
}

export function DetailCardActions({
  children
}: Readonly<{ children: ReactNode }>) {
  return <div className="detail-card-actions" data-card-actions>
    {children}
  </div>;
}
