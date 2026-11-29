import { route } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";
import { getSettings } from "@/modules/settings/settings.service";

/**
 * The business details printed on quotations (name, address, GSTIN, contact, terms). Readable by anyone who can see a
 * quotation, so the live preview works for sales staff who cannot open the Settings page. No other settings are returned.
 */
export const GET = route({
  permission: "quotations.quotation.read",
  handler: async () => {
    const s = await getSettings();
    return ok({
      businessName: s.businessName, businessState: s.businessState, businessGstin: s.businessGstin, businessAddress: s.businessAddress,
      businessPhone: s.businessPhone, businessEmail: s.businessEmail, businessBankDetails: s.businessBankDetails,
      quotationTerms: s.quotationTerms, quotationValidityDays: s.quotationValidityDays,
    });
  },
});
