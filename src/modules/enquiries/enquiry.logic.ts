import { AppError } from "@/lib/errors/app-error";
import type { EnquiryStatus } from "./enquiry.model";

const TRANSITIONS: Record<EnquiryStatus, EnquiryStatus[]> = {
  new: ["contacted", "lost"],
  contacted: ["interested", "quotation_sent", "lost"],
  interested: ["quotation_sent", "lost"],
  quotation_sent: ["interested", "converted", "lost"],
  converted: [],
  lost: [],
};

export const canMoveEnquiry = (from: EnquiryStatus, to: EnquiryStatus) => TRANSITIONS[from]?.includes(to) ?? false;

export function assertEnquiryTransition(from: EnquiryStatus, to: EnquiryStatus) {
  if (!canMoveEnquiry(from, to)) throw new AppError("INVALID_STATUS_TRANSITION", `An enquiry cannot move from "${from}" to "${to}"`);
}
