"use client";

import React from "react";
import {
  BatteryCharging,
  Bluetooth,
  Car,
  Cpu,
  Flame,
  Lightbulb,
  Microwave,
  Refrigerator,
  Tv,
  Waves,
  Wind,
} from "lucide-react";
import { ApplianceCategory } from "@/lib/diagnostics/types";

export function ApplianceIcon({
  category,
  className = "w-4 h-4",
}: {
  category: ApplianceCategory;
  className?: string;
}) {
  switch (category) {
    case "lighting":
      return <Lightbulb className={className} />;
    case "smart_bt":
      return <Bluetooth className={className} />;
    case "ac":
      return <Wind className={className} />;
    case "fridge":
      return <Refrigerator className={className} />;
    case "tv":
      return <Tv className={className} />;
    case "washer":
      return <Waves className={className} />;
    case "microwave":
      return <Microwave className={className} />;
    case "geyser":
      return <Flame className={className} />;
    case "inverter":
      return <BatteryCharging className={className} />;
    case "car":
      return <Car className={className} />;
    default:
      return <Cpu className={className} />;
  }
}
