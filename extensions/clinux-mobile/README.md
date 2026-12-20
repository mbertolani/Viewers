# @clinux/clinux-mobile

Extensão Clinux/Genesis para o OHIF 3.14. Compilada no app via
`platform/app/pluginConfig.json`, sem alterar o código do OHIF.

## O que contém

| Módulo | Conteúdo |
|---|---|
| `preRegistration` | Correções de imagem do Cornerstone (`src/imageFixes/`): rescale pulado no iOS (TC estourando em branco com RescaleSlope não inteiro) e cor esverdeada em YBR_FULL_422 com JPEG Extended/Lossless. Valem para desktop e mobile. |
| `layoutTemplateModule.mobileViewerLayout` | Interface mobile: barra superior com logo Genesis e ferramentas de toque, faixa de séries recolhível e um viewport. Toque simples na thumbnail abre a série. |
| `hangingProtocolModule.mobile` | Um único viewport (1x1). |
| `commandsModule` | `setMobileTool` (1 dedo aciona a ferramenta escolhida) e `copyViewportImageToClipboard` (imagem + anotações). |
| `customizationModule.clinux` | Hora do estudo no overlay; botão Capture copia a imagem para a área de transferência. |

## Como é ativada

Tudo é ligado em `platform/app/public/config/clinux.js`:

- `modesConfiguration` troca o layout e o hanging protocol do modo `viewer`
  (longitudinal) quando o aparelho é mobile. A URL `/viewer/...` não muda.
- `customizationService.global` aplica `@clinux/clinux-mobile.customizationModule.clinux`.

Detecção de mobile: `?mobile=1|true` força, `?mobile=0|false` desliga; sem o
parâmetro, usa user agent, ponteiro de toque ou tela de toque pequena. A regra
existe em `src/utils/isMobile.ts` e, duplicada, no `config/clinux.js` (que roda
antes do app): mantenha as duas iguais.

## Testes

```bash
pnpm exec jest extensions/clinux-mobile
```
