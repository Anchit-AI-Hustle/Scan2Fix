import { FAULT_CODE_DATABASE } from "../diagnostics/catalog";
import { formatInrRange } from "../diagnostics/engine";
import { AgentAssessmentContext, AgentResponse } from "./types";

export function fallbackPrompts(
  assessment: AgentAssessmentContext | null,
  lastMessage = ""
): string[] {
  const category = assessment?.category ?? "general";
  const device = assessment?.applianceName ?? "the device";
  const text = lastMessage.toLowerCase();
  let prompts: string[] = [];

  if (category === "lighting" || text.includes("light") || text.includes("buzz")) {
    prompts = [
      "Why are the lights making noise when running?",
      "Is this buzzing a fire hazard?",
      "Could the dimmer switch be causing this?",
      "Walk me through checking this safely",
    ];
  } else if (category === "ac") {
    prompts = [
      `Why is ${device} not cooling effectively?`,
      "Could this be a refrigerant or airflow problem?",
      "What checks are safe before calling a technician?",
      "What does the current fault code mean?",
    ];
  } else if (category === "fridge") {
    prompts = [
      "Why is my fridge clicking every 10 minutes?",
      "Why is the freezer cold but lower fridge warm?",
      "How do I inspect the door gasket and condenser coils?",
      "What does the current fault code mean?",
    ];
  } else if (category === "tv") {
    prompts = [
      "Why is my TV making a high-pitched whine?",
      "Screen is black with audio playing — what failed?",
      "What does 6 red standby blinks mean?",
      "Is it safe to inspect a TV power board?",
    ];
  } else if (category === "washer") {
    prompts = [
      "Why is my washing machine not draining (OE)?",
      "Why is the drum banging loudly during spin?",
      "How do I safely clear the bottom coin trap filter?",
      "What repair cost should I expect in INR?",
    ];
  } else if (category === "car") {
    prompts = [
      "What does the active fault code mean?",
      "Is it safe to drive with this fault?",
      "Which parts should I check first?",
      "What does a licensed technician need to diagnose?",
    ];
  } else if (category === "geyser") {
    prompts = [
      "Could there be an electrical or heating hazard?",
      "Why is my geyser sizzling or popping inside?",
      "What should I check before service?",
      "Should I switch off power immediately?",
    ];
  } else if (category === "inverter") {
    prompts = [
      "Why is my inverter humming loudly or beeping?",
      "Why is battery backup time dropping fast?",
      "How do I check distilled water and terminals safely?",
      "What does LB-02 mean?",
    ];
  } else if (assessment) {
    prompts = [
      `Explain the main fault in ${device}`,
      "Is it safe to operate this device now?",
      "Walk me through the first safe check",
      "Which repair needs a licensed technician?",
    ];
  } else {
    prompts = [
      "Why are my lights buzzing when turned on?",
      "My AC is running but not cooling",
      "What sounds mean I should turn off power immediately?",
      "What should I check before calling a technician?",
    ];
  }

  return Array.from(new Set(prompts)).slice(0, 4);
}

export function deterministicAgentResponse(
  assessment: AgentAssessmentContext | null,
  message: string
): AgentResponse {
  const lower = message.toLowerCase();
  const mentionsGas =
    /\b(gas leak|smell(s|ing)? gas|rotten egg|sulfur|sulphur|propane|natural gas)\b/.test(lower);
  const mentionsElectrical =
    /\b(burning smell|smoke|sparking|arcing|crackling|hot switch|overheating|breaker trip|flicker|shock|tingle)\b/.test(lower);
  const mentionsHeatOrFire =
    /\b(smoke|fire|flame|burning|overheating|hot battery|swollen battery)\b/.test(lower);

  let safetyWarning: string | null = null;
  let text: string;

  if (mentionsGas) {
    safetyWarning =
      "Safety warning: If you suspect a gas leak, do not operate electrical switches, use flames, or try to locate the leak. Leave the building and contact your local gas emergency service from outside.";
  } else if (mentionsHeatOrFire) {
    safetyWarning =
      "Safety warning: Smoke, fire, or an overheating or swollen battery can cause injury. Move away, do not touch or charge the device, and contact emergency services if there is smoke or fire.";
  } else if (mentionsElectrical) {
    safetyWarning =
      "Safety warning: Stop using the equipment. If it is safe to do so, isolate power at the breaker. Do not touch exposed wiring or open the equipment; contact a licensed electrician for sparking, arcing, or repeated breaker trips.";
  }

  const prefix = safetyWarning ? `${safetyWarning}\n\n` : "";

  // 1. Direct fault code lookup from FAULT_CODE_DATABASE
  const matchedFault = FAULT_CODE_DATABASE.find((f) => {
    const escaped = f.code.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&");
    return new RegExp(`\\b${escaped}\\b`, "i").test(message);
  });

  if (matchedFault) {
    text = `${prefix}**${matchedFault.code} — ${matchedFault.title}**\nSeverity: ${matchedFault.severity.toUpperCase()} | Indicative Cost: ${formatInrRange(matchedFault.estimatedCostInr)}\n\n**Likely Causes**\n${matchedFault.probableCauses.map((c) => `- ${c}`).join("\n")}\n\n**Safe Next Steps**\n${matchedFault.diySteps.map((s, i) => `${i + 1}. ${s}`).join("\n")}\n\n**Safety Note**: ${matchedFault.safetyWarning}`;
  } else if (
    /\b(light|lights|led|bulb|lamp|dimmer|tube)\b/.test(lower) &&
    /\b(buzz|buzzing|noise|hum|humming|whine|sound|flicker|glow)\b/.test(lower)
  ) {
    text = `${prefix}**Likely Causes**\n- Incompatible dimmer, bulb, or LED driver\n- Loose transformer coil or LED driver components\n- Loose wiring or arcing at a switch, socket, or fixture\n- Aging ballast or failing capacitor\n\n**Safe Next Steps**\n1. Turn the fixture off. If there is heat, smoke, burning smell, breaker trip, or repeated flicker, isolate it at the breaker.\n2. Confirm whether the bulb and dimmer are compatible and rated for LED loads (smart LEDs must be on standard ON/OFF switches, not rotary fan/triac dimmers).\n3. Replace only the bulb with a known-compatible product after power is off. Stop and call a licensed electrician if buzzing remains or wiring may be involved.\n\nTell me whether the sound is a steady hum, harsh buzz, or crackling, and whether flickering or heat is visible.`;
  } else if (/\b(ac|air ?conditioner|cool|cooling|refrigerant)\b/.test(lower)) {
    text = `${prefix}**Likely Causes (Air Conditioner)**\n- Clogged indoor mesh filters or dirty outdoor condenser fins restricting heat exchange\n- Low R32/R410A refrigerant charge causing coil icing and high compressor discharge temperature (E4)\n- Weak outdoor fan or compressor run capacitor causing loud humming\n\n**Safe Next Steps**\n1. Switch off the AC MCB before opening the indoor filter flap and wash dusty mesh filters.\n2. Check whether the outdoor fan spins freely and whether frost is forming on the thin copper pipe.\n3. If warm air persists or ice forms, switch off cooling and schedule a certified HVAC technician (₹1,800–₹4,200 typical range).`;
  } else if (/\b(fridge|refrigerator|freezer|click|clicking)\b/.test(lower)) {
    text = `${prefix}**Likely Causes (Refrigerator)**\n- Failed PTC starter relay or overload protector causing repeating clicks every 5–15 minutes (Er FF)\n- Frost-locked freezer evaporator fan or open defrost heater (Er dH)\n- Dusty rear condenser coils or weak door gasket seal\n\n**Safe Next Steps**\n1. Unplug the refrigerator before inspecting the rear clearance (keep at least 10 cm from the wall) and gently vacuum dust off rear coils.\n2. Test the door rubber gasket by closing it on a sheet of paper — it should resist sliding out.\n3. If compressor clicking continues, stop repeated restarts and have a technician replace the PTC relay/overload protector (₹850–₹2,400).`;
  } else if (/\b(tv|television|blink|backlight|screen)\b/.test(lower)) {
    text = `${prefix}**Likely Causes (Television / Display)**\n- Open or shorted LED backlight strip triggering power-board protection (e.g., 6 red blinks)\n- Aging electrolytic filter capacitors on the SMPS board causing high-pitched transformer coil whine\n\n**Safe Next Steps**\n1. Shine a flashlight closely at the dark screen while sound plays — a faint image confirms failed LED backlight strips.\n2. Unplug the TV for 10 minutes, hold the physical power button for 30 seconds, and plug into a surge-protected socket.\n3. Never open a TV chassis yourself (SMPS capacitors retain lethal 400V DC); schedule service (₹1,800–₹5,500).`;
  } else if (/\b(washer|washing|drain|spin|drum|bang)\b/.test(lower)) {
    text = `${prefix}**Likely Causes (Washing Machine)**\n- Coins, lint, or hairpins jamming the bottom-front coin trap / drain pump (OE)\n- Unbalanced laundry load, unlevel feet, or worn shock absorbers causing violent spin banging (UE)\n\n**Safe Next Steps**\n1. Unplug the machine, place a shallow tray under the bottom-front service flap, and carefully clear the coin trap filter (watch for hot water).\n2. Check that the drain hose is unkinked and sits 60–90 cm above the floor.\n3. Level all four cabinet feet so the machine does not rock before running a balanced spin test.`;
  } else if (/\b(geyser|water heater|sizzl|popping|scale)\b/.test(lower)) {
    text = `${prefix}**Likely Causes (Water Heater / Geyser)**\n- Hard-water calcium scale insulating the copper heating element (causes sizzling/popping and dry-heat trips)\n- Degraded heating element insulation causing elevated earth leakage (> 3.5 mA)\n\n**Safe Next Steps**\n1. Press TEST then RESET on the ELCB/PRCD safety plug to verify shock protection works.\n2. If you feel any tingle or the ELCB trips, switch off the geyser MCB immediately and do not use hot water until inspected by a licensed electrician.\n3. Schedule tank descaling and anode rod service every 18–24 months (₹700–₹2,200).`;
  } else if (/\b(inverter|ups|backup|tubular|beep)\b/.test(lower)) {
    text = `${prefix}**Likely Causes (Inverter / UPS)**\n- Sulfated battery plates or low distilled water level reducing backup time (LB-02)\n- Corroded battery terminals causing voltage sag and 100 Hz transformer hum under load\n\n**Safe Next Steps**\n1. Check battery level floats and top up ONLY with distilled water (never tap water or acid).\n2. Keep sparks and metal tools away from battery terminals; have corroded clamps cleaned and tightened.\n3. Verify connected load is within the inverter VA rating (avoid irons/geysers on backup circuits).`;
  } else if (/\b(car|engine|obd|misfire|alternator|crank)\b/.test(lower)) {
    text = `${prefix}**Likely Causes (Vehicle / OBD-II)**\n- Worn spark plugs, ignition coils, or vacuum leak causing cylinder misfires (P0300)\n- Failing alternator voltage regulator, loose serpentine belt, or aged 12V battery causing low system voltage (P0562)\n\n**Safe Next Steps**\n1. If the Check Engine Light is flashing, avoid high-RPM driving to protect the catalytic converter.\n2. Check idle charging voltage via OBD-II (healthy alternator outputs 13.8V–14.5V).\n3. Inspect battery terminal tightness and belt condition only with the engine OFF and cool.`;
  } else if (/\b(cost|price|inr|rupee|estimate)\b/.test(lower) && assessment) {
    const matched = assessment.faults.map((f) => {
      const db = FAULT_CODE_DATABASE.find(
        (item) => item.code.toUpperCase() === f.code.toUpperCase()
      );
      return {
        code: f.code,
        title: f.title,
        range: db?.estimatedCostInr ?? ([500, 2500] as [number, number]),
      };
    });
    const min = matched.reduce((s, r) => s + r.range[0], 0);
    const max = matched.reduce((s, r) => s + r.range[1], 0);
    text = `${prefix}**Indicative Repair Range for ${assessment.applianceName}**\n${matched.length === 0 ? "No active fault codes are listed (₹0 estimated)." : `${matched.length} active fault(s) totaling ${formatInrRange([min, max])}:\n${matched.map((r) => `- ${r.code}: ${r.title} (${formatInrRange(r.range)})`).join("\n")}`}`;
  } else if (assessment) {
    const scoreText =
      assessment.overallScore === null
        ? "not yet assessed"
        : `${assessment.overallScore}/100`;
    text = `${prefix}**Assessment Context**\n${assessment.applianceName} is reported as ${assessment.verdict} with a health score of ${scoreText}.\n\n**Likely Findings**\n${assessment.faults.length
      ? assessment.faults.map((fault) => `- ${fault.code}: ${fault.title} (${fault.severity})`).join("\n")
      : "- No active fault codes are stored, so symptoms need to be isolated."}\n\n**Safe Next Step**\nStop use for any critical, burning, overheating, gas, pressurized, or structural concern. Otherwise inspect only external, manufacturer-approved points.`;
  } else {
    text = `${prefix}Tell me the device category and exact symptoms, such as when the problem happens, whether there is heat or odor, and what warning lights or fault codes are visible. I will keep the first steps limited to external checks and will flag when a licensed technician is required.`;
  }

  return {
    text,
    suggestedPrompts: fallbackPrompts(assessment, message),
    safetyWarning,
  };
}
