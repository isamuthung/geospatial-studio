import type { LucideIcon } from "lucide-react";
import {
  Accessibility,
  Antenna,
  Beer,
  Building2,
  Bus,
  CableCar,
  Car,
  Church,
  CircleParking,
  Coffee,
  CreditCard,
  Cross,
  Drama,
  Factory,
  FerrisWheel,
  Fish,
  Flag,
  Flame,
  Fuel,
  Dumbbell,
  GraduationCap,
  Grape,
  Hospital,
  Hotel,
  House,
  Info,
  Landmark,
  Library,
  Mail,
  MapPin,
  Mountain,
  Music,
  PawPrint,
  Pill,
  PersonStanding,
  Pin,
  Plane,
  PlugZap,
  Puzzle,
  Sailboat,
  Scale,
  School,
  Shield,
  ShoppingBag,
  ShoppingCart,
  Tent,
  TrainFront,
  TreePine,
  Trees,
  Utensils,
  Waves,
} from "lucide-react";

import { GROUP_COLOR, type PlatformPointIcon } from "@/lib/point-icons/catalog";
import { pointColorOverride } from "@/lib/point-icons/user-point-icons";

const LUCIDE: Record<string, LucideIcon> = {
  airport: Plane,
  "aerial-tram": CableCar,
  bus: Bus,
  train: TrainFront,
  subway: TrainFront,
  ferry: Sailboat,
  car: Car,
  parking: CircleParking,
  border: Flag,
  trail: Trees,
  fuel: Fuel,
  charging: PlugZap,
  atm: CreditCard,
  "city-hall": Building2,
  courthouse: Scale,
  embassy: Landmark,
  post: Mail,
  library: Library,
  school: School,
  university: GraduationCap,
  info: Info,
  restaurant: Utensils,
  coffee: Coffee,
  bar: Beer,
  hotel: Hotel,
  grocery: ShoppingCart,
  shopping: ShoppingBag,
  bank: Landmark,
  house: House,
  worship: Church,
  cemetery: Cross,
  hospital: Hospital,
  pharmacy: Pill,
  police: Shield,
  fire: Flame,
  accessibility: Accessibility,
  park: Trees,
  playground: Puzzle,
  campground: Tent,
  beach: Waves,
  golf: Flag,
  amusement: FerrisWheel,
  theatre: Drama,
  music: Music,
  museum: Landmark,
  zoo: PawPrint,
  aquarium: Fish,
  sports: Dumbbell,
  mountain: Mountain,
  vineyard: Grape,
  landmark: Landmark,
  reservation: TreePine,
  "radio-tower": Antenna,
  industrial: Factory,
  military: Shield,
  telecom: Antenna,
  "map-pin": MapPin,
  pushpin: Pin,
  flag: Flag,
  shield: Shield,
};

/** Lucide has no toilet in older sets — use a simple droplet-adjacent restroom mark. */
function DropletFallback({
  size = 22,
  color = "currentColor",
  strokeWidth = 2,
}: {
  size?: number;
  color?: string;
  strokeWidth?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="12" cy="8" r="3" />
      <path d="M6 20c0-3.3 2.7-6 6-6s6 2.7 6 6" />
    </svg>
  );
}

function PrimitiveSvg({
  kind,
  color,
  size,
}: {
  kind: string;
  color: string;
  size: number;
}) {
  const common = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
  };
  if (kind === "circle") {
    return (
      <svg {...common}>
        <circle cx="12" cy="12" r="8" fill={color} />
      </svg>
    );
  }
  if (kind === "square") {
    return (
      <svg {...common}>
        <rect x="5" y="5" width="14" height="14" fill={color} />
      </svg>
    );
  }
  if (kind === "rounded-square") {
    return (
      <svg {...common}>
        <rect x="5" y="5" width="14" height="14" rx="4" fill={color} />
      </svg>
    );
  }
  if (kind === "triangle") {
    return (
      <svg {...common}>
        <path d="M12 4 L21 19 H3 Z" fill={color} />
      </svg>
    );
  }
  if (kind === "diamond") {
    return (
      <svg {...common}>
        <path d="M12 3 L21 12 L12 21 L3 12 Z" fill={color} />
      </svg>
    );
  }
  if (kind === "hexagon") {
    return (
      <svg {...common}>
        <path d="M8 4.5 H16 L20.5 12 L16 19.5 H8 L3.5 12 Z" fill={color} />
      </svg>
    );
  }
  if (kind === "octagon") {
    return (
      <svg {...common}>
        <path d="M8.5 3.5 H15.5 L20.5 8.5 V15.5 L15.5 20.5 H8.5 L3.5 15.5 V8.5 Z" fill={color} />
      </svg>
    );
  }
  if (kind === "star") {
    return (
      <svg {...common}>
        <path
          d="M12 3.2 L14.4 8.6 L20.2 9.2 L16 13.2 L17.2 19 L12 16.2 L6.8 19 L8 13.2 L3.8 9.2 L9.6 8.6 Z"
          fill={color}
        />
      </svg>
    );
  }
  if (kind === "box-pin") {
    return (
      <svg {...common}>
        <rect x="6" y="3.5" width="12" height="10" rx="1.5" fill={color} />
        <path d="M12 13.5 L16 20.5 H8 Z" fill={color} />
      </svg>
    );
  }
  if (kind === "tear-pin") {
    return (
      <svg {...common}>
        <path
          d="M12 3 C16.8 3 20 7.2 20 11.4 C20 16.2 12 22 12 22 C12 22 4 16.2 4 11.4 C4 7.2 7.2 3 12 3 Z"
          fill={color}
        />
        <circle cx="12" cy="11" r="3" fill="#fff" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <circle cx="12" cy="12" r="8" fill={color} />
    </svg>
  );
}

const PRIMITIVES = new Set([
  "circle",
  "square",
  "rounded-square",
  "triangle",
  "diamond",
  "hexagon",
  "octagon",
  "star",
  "box-pin",
  "tear-pin",
]);

export function defaultPointColor(icon: PlatformPointIcon): string {
  return GROUP_COLOR[icon.group] || "#52525b";
}

export function pointColor(icon: PlatformPointIcon): string {
  return pointColorOverride(icon.id) || defaultPointColor(icon);
}

export function PointGlyph({
  icon,
  size = 22,
  color,
}: {
  icon: PlatformPointIcon;
  size?: number;
  color?: string;
}) {
  const ink = color || pointColor(icon);
  if (icon.dataUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={icon.dataUrl}
        alt=""
        width={size}
        height={size}
        className="object-contain"
      />
    );
  }
  if (PRIMITIVES.has(icon.glyph)) {
    return <PrimitiveSvg kind={icon.glyph} color={ink} size={size} />;
  }
  if (icon.glyph === "restroom") {
    return <DropletFallback size={size} color={ink} />;
  }
  const Lucide = LUCIDE[icon.glyph];
  if (Lucide) {
    return <Lucide size={size} color={ink} strokeWidth={2} />;
  }
  return <PersonStanding size={size} color={ink} strokeWidth={2} />;
}
