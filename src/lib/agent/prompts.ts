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
      "Why is the water temperature inconsistent?",
      "What should I check before service?",
      "Should I switch off power immediately?",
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
    /\b(burning smell|smoke|sparking|arcing|crackling|hot switch|overheating|breaker trip|flicker)\b/.test(lower);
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

  if (lower.includes("light") && (lower.includes("buzz") || lower.includes("noise"))) {
    text = `${safetyWarning ? safetyWarning + "\n\n" : ""}**Likely Causes**\n- Incompatible dimmer, bulb, or LED driver\n- Loose transformer coil or LED driver components\n- Loose wiring or arcing at a switch, socket, or fixture\n- Aging ballast or failing capacitor\n\n**Safe Next Steps**\n1. Turn the fixture off. If there is heat, smoke, burning smell, breaker trip, or repeated flicker, isolate it at the breaker.\n2. Confirm whether the bulb and dimmer are compatible and rated for LED loads.\n3. Replace only the bulb with a known-compatible product after power is off. Stop and call a licensed electrician if buzzing remains or wiring may be involved.\n\nTell me whether the sound is a steady hum, harsh buzz, or crackling, and whether flickering or heat is visible.`;
  } else if (assessment) {
    text = `${safetyWarning ? safetyWarning + "\n\n" : ""}**Assessment Context**\n${assessment.applianceName} is reported as ${assessment.verdict} with a health score of ${assessment.overallScore}/100.\n\n**Likely Findings**\n${assessment.faults.length
      ? assessment.faults.map((fault) => `- ${fault.code}: ${fault.title} (${fault.severity})`).join("\n")
      : "- No active fault codes are stored, so symptoms need to be isolated."}\n\n**Safe Next Step**\nStop use for any critical, burning, overheating, gas, pressurized, or structural concern. Otherwise inspect only external, manufacturer-approved points.`;
  } else {
    text = `${safetyWarning ? safetyWarning + "\n\n" : ""}Tell me the device category and exact symptoms, such as when the problem happens, whether there is heat or odor, and what warning lights or fault codes are visible. I will keep the first steps limited to external checks and will flag when a licensed technician is required.`;
  }

  return {
    text,
    suggestedPrompts: fallbackPrompts(assessment, message),
    safetyWarning,
  };
}
