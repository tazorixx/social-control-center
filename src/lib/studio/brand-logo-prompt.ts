export const UNIVERSAL_BRAND_LOGO_INSTRUCTION_VERSION = "v1";

export const UNIVERSAL_BRAND_LOGO_INSTRUCTION =
  "Use the attached company logo as the official brand identity reference for this creation. Study the actual supplied logo before designing. Integrate it intelligently wherever appropriate. Automatically determine the most suitable position, scale, spacing, contrast and visual treatment based on the composition. Do not use a fixed position or fixed-size template. Preserve the logo's identity, spelling, proportions, colours and transparency. Never stretch, distort, unnecessarily redraw or place it inside an artificial square, circle, badge, sticker, card or decorative background. Avoid covering faces, products, important objects, headlines, subtitles or essential information. For videos, maintain consistent brand identity across scenes while adapting placement naturally to each scene. Preserve the original transparent asset and use it as a clean local overlay when exact logo reproduction is necessary. Do not force the logo where it would damage the design. Never claim that the logo was used unless the actual reference or overlay was successfully applied.";

export function appendUniversalBrandLogoInstruction(
  originalPrompt: string,
  brandingEnabled: boolean
): {
  originalPrompt: string;
  combinedPrompt: string;
  appended: boolean;
  version: string;
} {
  if (!brandingEnabled) {
    return {
      originalPrompt,
      combinedPrompt: originalPrompt,
      appended: false,
      version: "",
    };
  }
  if (originalPrompt.includes(UNIVERSAL_BRAND_LOGO_INSTRUCTION)) {
    return {
      originalPrompt,
      combinedPrompt: originalPrompt,
      appended: true,
      version: UNIVERSAL_BRAND_LOGO_INSTRUCTION_VERSION,
    };
  }
  const trimmed = originalPrompt.trimEnd();
  const combinedPrompt = trimmed
    ? `${trimmed}\n\n${UNIVERSAL_BRAND_LOGO_INSTRUCTION}`
    : UNIVERSAL_BRAND_LOGO_INSTRUCTION;
  return {
    originalPrompt,
    combinedPrompt,
    appended: true,
    version: UNIVERSAL_BRAND_LOGO_INSTRUCTION_VERSION,
  };
}
