/** How a customer reached the showroom. Shared by enquiries, orders and the forms, so a new channel is added in one place. */
export const LEAD_SOURCES = ["phone", "whatsapp", "social_media", "email", "walk_in", "website", "referral", "other"] as const;
export type LeadSource = (typeof LEAD_SOURCES)[number];

export const LEAD_SOURCE_LABEL: Record<LeadSource, string> = {
  phone: "Phone call",
  whatsapp: "WhatsApp",
  social_media: "Social media (Instagram / Facebook)",
  email: "Email",
  walk_in: "Walk-in",
  website: "Website",
  referral: "Referral",
  other: "Other",
};

/** What to show for an enquiry's source: its label, plus the platform the user typed when they chose "Other". */
export function sourceLabel(source: string, detail?: string | null): string {
  const base = LEAD_SOURCE_LABEL[source as LeadSource] ?? source.replace(/_/g, " ");
  return source === "other" && detail ? `Other: ${detail}` : base;
}
