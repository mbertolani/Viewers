import React from 'react';
import { AboutModal } from '@ohif/ui-next';

/**
 * Divide a versão do OHIF em que o build se baseia (version.txt, injetada pelo
 * build como process.env.VERSION_NUMBER) em principal e beta:
 * "3.14.0" -> ["3.14.0", ""]; "3.12.0-beta.24" -> ["3.12.0", "beta.24"].
 */
export function splitVersion(versionNumber: string): [string, string] {
  const [main = '', ...rest] = String(versionNumber || '').trim().split('-');
  return [main, rest.join('-')];
}

/**
 * "Quem somos" (modal Sobre) da Clinux/Genesis: logo Genesis, DicomVix Viewer, a
 * versão do OHIF em que este build se baseia e a autoria Clinux/Genesis.
 * Substitui o `ohif.aboutModal` do OHIF pela customização `clinux`.
 */
function ClinuxAboutModal() {
  const [main, beta] = splitVersion(process.env.VERSION_NUMBER);

  return (
    <AboutModal className="w-[400px]">
      <img
        src="/clinux/genesis.png"
        alt="Genesis Tecnologia"
        style={{ height: 48, width: 'auto', margin: '0 auto 8px' }}
      />
      <AboutModal.ProductName>DicomVix Viewer</AboutModal.ProductName>
      {main && <AboutModal.ProductVersion>{main}</AboutModal.ProductVersion>}
      {beta && <AboutModal.ProductBeta>{beta}</AboutModal.ProductBeta>}

      <AboutModal.Body>
        <AboutModal.DetailItem
          label="Clinux DicomVix by OHIF"
          value="Genesis Tecnologia"
        />
        {main && (
          <AboutModal.DetailItem
            label="Baseado no OHIF Viewer"
            value={`v${main}${beta ? `-${beta}` : ''}`}
          />
        )}
      </AboutModal.Body>
    </AboutModal>
  );
}

// Título do modal (o cabeçalho do OHIF lê `title`; sem ele seria "OHIF Viewer - Sobre").
// O item do menu continua vindo da tradução ("Quem somos" em pt-BR).
ClinuxAboutModal.title = 'DicomVix Viewer - Quem somos';

export default ClinuxAboutModal;
