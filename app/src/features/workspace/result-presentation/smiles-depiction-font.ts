import fontUrl from "../../../assets/fonts/inter-4.1/Inter-Regular.woff2?url";

const DEPICTION_FONT_FACE = "NMR Depiction";

export const SMILES_DEPICTION_FONT = Object.freeze({
  browserUrl: fontUrl,
  face: DEPICTION_FONT_FACE,
  family: `"${DEPICTION_FONT_FACE}", sans-serif`
});

let depictionFont: FontFace | undefined;

export async function loadSmilesDepictionFont(): Promise<void> {
  depictionFont ??= new FontFace(
    SMILES_DEPICTION_FONT.face,
    `url(${SMILES_DEPICTION_FONT.browserUrl})`,
    {
      style: "normal",
      weight: "400"
    }
  );
  document.fonts.add(await depictionFont.load());
}
