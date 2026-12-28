import { Check } from "lucide-react";
import { STUDIO_CONCEPTS, STUDIO_PALETTES, saveStudioPreferences, useStudioPreferences } from "../lib/studioPreferences";

export default function StudioAppearancePanel() {
  const preferences = useStudioPreferences();
  return (
    <section className="studio-appearance bubiq-card" aria-label="Desain ruang kerja">
      <h3 className="bubiq-display">Desain ruang kerja</h3>
      <p>Layout dan warna workspace di perangkat ini.</p>
      <div className="studio-concept-options">
        {STUDIO_CONCEPTS.map((concept) => (
          <button key={concept.id} type="button" aria-pressed={preferences.concept === concept.id}
            onClick={() => saveStudioPreferences({ concept: concept.id })} className="studio-concept-option">
            <span className="studio-mini-layout" data-preview-concept={concept.id} aria-hidden="true">
              <i/><i/><i/><i/><i/>
            </span>
            <span className="studio-option-name">{concept.label}{preferences.concept === concept.id && <Check size={15}/>}</span>
            <span className="studio-option-description">{concept.description}</span>
          </button>
        ))}
      </div>
      <h4>Palet warna</h4>
      <div className="studio-palette-options">
        {STUDIO_PALETTES.map((palette) => (
          <button key={palette.id} type="button" aria-pressed={preferences.palette === palette.id}
            onClick={() => saveStudioPreferences({ palette: palette.id })} className="studio-palette-option">
            <span className="studio-swatches" aria-hidden="true">
              {palette.colors.map((color) => <i key={color} style={{ background: color }}/>)}
            </span>
            <span className="studio-option-name">{palette.label}{preferences.palette === palette.id && <Check size={15}/>}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
