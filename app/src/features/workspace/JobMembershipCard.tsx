import { type ReactNode, useRef } from "react";
import type { IdentityColorStyle } from "../../ui/identity-color";
import { DetailCard } from "../../ui/DetailCard";
import { DetailCardContent } from "../../ui/DetailCardContent";
import { SymbolButton } from "../../ui/SymbolButton";
import type { CardReference } from "../../ui/ReferencePopover";
import { DetailCardHeader } from "../../ui/DetailCardHeader";
import { ColumnJobMembershipFact, jobMembershipChoiceDisabled, type JobMembershipChoice } from "./ColumnJobMembershipFact";
import { InteractiveCard, type InteractiveCardActivation } from "./InteractiveCard";

/** Broadens the existing checkbox's hit area only while editing membership.
 * Native checkbox changes remain the single action path, including card clicks.
 */
export function JobMembershipCard({ choice, browsingActivation, children, ...card }: Readonly<{
  id: string;
  identityColor: IdentityColorStyle;
  heading: ReactNode;
  reference: CardReference | null;
  choice: JobMembershipChoice | undefined;
  browsingActivation?: InteractiveCardActivation;
  children: (membership: ReactNode) => ReactNode;
}>) {
  const checkbox = useRef<HTMLInputElement>(null);
  const membership = choice === undefined ? null : <ColumnJobMembershipFact {...choice} inputRef={checkbox} />;
  const activation = choice?.editing === true ? {
    label: choice.label,
    selected: choice.selected === true,
    disabled: jobMembershipChoiceDisabled(choice),
    selectionControl: checkbox,
    onActivate: () => checkbox.current?.click()
  } : browsingActivation;
  if (activation !== undefined) {
    return <InteractiveCard {...card} reference={card.reference} activation={activation}
      actions={choice?.editing === true && browsingActivation !== undefined ? <SymbolButton
        label={browsingActivation.label}
        symbol={<svg viewBox="0 0 24 24"><path d="M5 12h14m-6-6 6 6-6 6" /></svg>}
        busy={false}
        disabled={browsingActivation.disabled}
        onClick={browsingActivation.onActivate}
      /> : undefined}>{children(membership)}</InteractiveCard>;
  }
  return <DetailCard reference={card.reference} id={card.id} tabIndex={-1} style={card.identityColor}>
    <DetailCardContent>
      <DetailCardHeader>{card.heading}</DetailCardHeader>
      {children(membership)}
    </DetailCardContent>
  </DetailCard>;
}
