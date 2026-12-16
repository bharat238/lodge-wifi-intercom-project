import type { SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement>;

function Icon(props: IconProps) {
  return (
    <svg
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      viewBox="0 0 24 24"
      {...props}
    >
      <circle cx="12" cy="12" r="9" />
    </svg>
  );
}

export const AlertCircle = Icon;
export const AlertTriangle = Icon;
export const ArrowRight = Icon;
export const BedDouble = Icon;
export const BellRing = Icon;
export const BrainCircuit = Icon;
export const CalendarClock = Icon;
export const Check = Icon;
export const CheckCheck = Icon;
export const CheckCircle2 = Icon;
export const ChevronLeft = Icon;
export const ChevronRight = Icon;
export const Copy = Icon;
export const ExternalLink = Icon;
export const History = Icon;
export const KeyRound = Icon;
export const Lock = Icon;
export const LockOpen = Icon;
export const LogOut = Icon;
export const Mic = Icon;
export const MicOff = Icon;
export const Moon = Icon;
export const MessageSquare = Icon;
export const Phone = Icon;
export const PhoneIncoming = Icon;
export const PhoneOff = Icon;
export const Plus = Icon;
export const Printer = Icon;
export const RefreshCw = Icon;
export const Router = Icon;
export const Search = Icon;
export const Send = Icon;
export const Shield = Icon;
export const ShieldCheck = Icon;
export const Sparkles = Icon;
export const Sun = Icon;
export const UserPlus = Icon;
export const Users = Icon;
export const Wifi = Icon;
export const WifiOff = Icon;
export const X = Icon;
