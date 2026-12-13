import { Match, Show, Switch, createUniqueId, type Component } from "solid-js"
import { getPetDesign, type PetDesignId, type PetMood } from "./pet-designs"
export * from "./pet-designs"

export const HandDrawnPetIllustration: Component<{
  designId: PetDesignId
  mood?: PetMood
  size?: number
  gazeX?: number
  gazeY?: number
  animated?: boolean
  class?: string
}> = (props) => {
  const uid = createUniqueId()
  const spec = () => getPetDesign(props.designId)
  const mood = () => props.mood ?? "idle"
  const px = () => props.size ?? 88
  const gx = () => Math.max(-3.2, Math.min(3.2, props.gazeX ?? 0))
  const gy = () => Math.max(-2.6, Math.min(2.6, props.gazeY ?? 0))

  const renderEyes = (leftX: number, rightX: number, eyeY: number, radius = 3.3) => {
    const m = mood()
    const ink = spec().ink
    return (
      <Switch
        fallback={
          <g class="sutradhar-pet-eyes-blink">
            <circle cx={leftX + gx()} cy={eyeY + gy()} r={radius} fill={ink} />
            <circle cx={rightX + gx()} cy={eyeY + gy()} r={radius} fill={ink} />
            <circle cx={leftX + gx() - 1} cy={eyeY + gy() - 1.1} r={1.05} fill="#ffffff" />
            <circle cx={rightX + gx() - 1} cy={eyeY + gy() - 1.1} r={1.05} fill="#ffffff" />
          </g>
        }
      >
        <Match when={m === "happy"}>
          <g stroke={ink} stroke-width="2.2" stroke-linecap="round" fill="none">
            <path d={`M${leftX - 4} ${eyeY + 1} Q${leftX} ${eyeY - 4.2} ${leftX + 4} ${eyeY + 1}`} />
            <path d={`M${rightX - 4} ${eyeY + 1} Q${rightX} ${eyeY - 4.2} ${rightX + 4} ${eyeY + 1}`} />
          </g>
        </Match>
        <Match when={m === "sleeping"}>
          <g stroke={ink} stroke-width="2" stroke-linecap="round" fill="none">
            <path d={`M${leftX - 3.8} ${eyeY} Q${leftX} ${eyeY + 3.2} ${leftX + 3.8} ${eyeY}`} />
            <path d={`M${rightX - 3.8} ${eyeY} Q${rightX} ${eyeY + 3.2} ${rightX + 3.8} ${eyeY}`} />
          </g>
        </Match>
      </Switch>
    )
  }

  const renderMouth = (cx: number, cy: number) => {
    const m = mood()
    const ink = spec().ink
    return (
      <Switch
        fallback={
          <path
            d={`M${cx - 4.2} ${cy} Q${cx - 1.8} ${cy + 2.8} ${cx} ${cy + 0.6} Q${cx + 1.8} ${cy + 2.8} ${cx + 4.2} ${cy}`}
            fill="none"
            stroke={ink}
            stroke-width="1.9"
            stroke-linecap="round"
          />
        }
      >
        <Match when={m === "speaking"}>
          <ellipse
            cx={cx}
            cy={cy + 1.5}
            rx="4.1"
            ry="3.6"
            fill="#e07a68"
            stroke={ink}
            stroke-width="1.8"
            class="sutradhar-pet-mouth-talk"
          />
        </Match>
        <Match when={m === "thinking"}>
          <path
            d={`M${cx - 2.6} ${cy + 1.2} Q${cx + 0.5} ${cy - 0.6} ${cx + 3.1} ${cy + 1.4}`}
            fill="none"
            stroke={ink}
            stroke-width="1.9"
            stroke-linecap="round"
          />
        </Match>
      </Switch>
    )
  }

  const renderGlassesIfComputerUse = (leftX: number, rightX: number, eyeY: number) => (
    <Show when={mood() === "computer_use" || (props.designId === "fukuro" && mood() === "thinking")}>
      <g stroke="#b45309" stroke-width="1.65" fill="rgba(254, 243, 199, 0.24)">
        <circle cx={leftX} cy={eyeY} r="7.2" />
        <circle cx={rightX} cy={eyeY} r="7.2" />
        <path d={`M${leftX + 7.2} ${eyeY} Q${(leftX + rightX) / 2} ${eyeY - 2.2} ${rightX - 7.2} ${eyeY}`} fill="none" />
      </g>
    </Show>
  )

  return (
    <svg
      width={px()}
      height={px()}
      viewBox="0 0 120 120"
      fill="none"
      class={`sutradhar-pet-svg ${props.animated !== false ? "is-animated" : ""} mood-${mood()} ${props.class ?? ""}`}
      data-pet-design={props.designId}
      data-pet-mood={mood()}
      aria-label={spec().defaultName}
    >
      <defs>
        <filter id={`sketch-${uid}`} x="-10%" y="-10%" width="120%" height="120%">
          <feTurbulence type="fractalNoise" baseFrequency="0.045" numOctaves="2" seed="7" result="noise" />
          <feDisplacementMap in="SourceGraphic" in2="noise" scale="1.15" xChannelSelector="R" yChannelSelector="G" />
        </filter>
        <radialGradient id={`wash-${uid}`} cx="38%" cy="32%" r="68%">
          <stop offset="0%" stop-color={spec().washSecondary} />
          <stop offset="68%" stop-color={spec().washPrimary} />
          <stop offset="100%" stop-color={spec().washPrimary} stop-opacity="0.88" />
        </radialGradient>
        <radialGradient id={`aura-${uid}`} cx="50%" cy="54%" r="48%">
          <stop offset="0%" stop-color={spec().washPrimary} stop-opacity="0.34" />
          <stop offset="100%" stop-color={spec().washPrimary} stop-opacity="0" />
        </radialGradient>
      </defs>

      {/* Soft hand-brushed paper watercolor wash halo */}
      <circle cx="60" cy="64" r="50" fill={`url(#aura-${uid})`} />
      <ellipse cx="60" cy="104" rx="28" ry="6.5" fill={spec().ink} fill-opacity="0.1" />

      {/* Main hand-drawn body group with organic sketch filter & gentle breath */}
      <g filter={`url(#sketch-${uid})`} class="sutradhar-pet-body-rig">
        <Switch>
          {/* 1. KITSUNE — Calligraphy Brush Fox */}
          <Match when={props.designId === "kitsune"}>
            <g>
              {/* Calligraphy brush tail */}
              <path
                class="sutradhar-pet-tail"
                d="M82 88 C105 84, 111 58, 97 47 C88 40, 79 53, 81 67 C82 76, 77 83, 73 87 Z"
                fill={`url(#wash-${uid})`}
                stroke={spec().ink}
                stroke-width="2.3"
                stroke-linejoin="round"
              />
              <path
                d="M97 47 C103 52, 104 61, 98 66 C94 61, 91 55, 90 49 Z"
                fill="#fffaf0"
                stroke={spec().ink}
                stroke-width="1.8"
                stroke-linejoin="round"
              />
              {/* Torso */}
              <path
                d="M40 72 C37 86, 42 99, 58 99 C74 99, 80 87, 76 72 Z"
                fill={`url(#wash-${uid})`}
                stroke={spec().ink}
                stroke-width="2.3"
                stroke-linejoin="round"
              />
              <path d="M49 75 Q58 88 67 75 Q64 95 58 96 Q52 95 49 75 Z" fill="#fffdf7" />
              {/* Ears */}
              <path
                class="sutradhar-pet-ear-left"
                d="M35 46 L26 18 L50 34 Z"
                fill={`url(#wash-${uid})`}
                stroke={spec().ink}
                stroke-width="2.3"
                stroke-linejoin="round"
              />
              <path d="M36 42 L30 24 L45 35 Z" fill="#fdebd2" />
              <path
                class="sutradhar-pet-ear-right"
                d="M81 46 L90 18 L66 34 Z"
                fill={`url(#wash-${uid})`}
                stroke={spec().ink}
                stroke-width="2.3"
                stroke-linejoin="round"
              />
              <path d="M80 42 L86 24 L71 35 Z" fill="#fdebd2" />
              {/* Head */}
              <path
                d="M31 54 C31 37, 85 37, 85 54 C85 69, 72 76, 58 76 C44 76, 31 69, 31 54 Z"
                fill={`url(#wash-${uid})`}
                stroke={spec().ink}
                stroke-width="2.35"
              />
              {/* Cream cheek fur */}
              <path
                d="M32 58 Q45 56 58 69 Q71 56 84 58 C82 70, 70 76, 58 76 C46 76, 34 70, 32 58 Z"
                fill="#fffdf8"
              />
              {/* Sketch crosshatch accents */}
              <path d="M55 39 L58 44 L61 39" stroke={spec().accent} stroke-width="1.8" stroke-linecap="round" />
              <ellipse cx="41" cy="62" rx="4.5" ry="2.6" fill={spec().blush} fill-opacity="0.45" />
              <ellipse cx="75" cy="62" rx="4.5" ry="2.6" fill={spec().blush} fill-opacity="0.45" />
              {renderEyes(46, 70, 55)}
              <ellipse cx="58" cy="62" rx="2.6" ry="1.9" fill={spec().ink} />
              {renderMouth(58, 65.5)}
              {renderGlassesIfComputerUse(46, 70, 55)}
            </g>
          </Match>

          {/* 2. FUKURO — Scholar Barn Owl */}
          <Match when={props.designId === "fukuro"}>
            <g>
              {/* Plump owl body */}
              <path
                d="M34 56 C30 34, 43 24, 60 24 C77 24, 90 34, 86 56 C89 78, 79 98, 60 98 C41 98, 31 78, 34 56 Z"
                fill={`url(#wash-${uid})`}
                stroke={spec().ink}
                stroke-width="2.35"
              />
              {/* Ear tufts */}
              <path d="M37 33 L29 22 L45 28" fill={spec().washPrimary} stroke={spec().ink} stroke-width="2.2" stroke-linejoin="round" />
              <path d="M83 33 L91 22 L75 28" fill={spec().washPrimary} stroke={spec().ink} stroke-width="2.2" stroke-linejoin="round" />
              {/* Heart parchment facial disc */}
              <path
                d="M60 40 C52 32, 38 37, 39 51 C40 63, 52 68, 60 70 C68 68, 80 63, 81 51 C82 37, 68 32, 60 40 Z"
                fill="#fffdf7"
                stroke={spec().ink}
                stroke-width="2"
              />
              {/* Hand-inked belly feather scallops */}
              <path
                d="M46 77 Q50 81 54 77 M57 78 Q61 82 65 78 M68 77 Q72 81 76 77 M50 86 Q55 90 60 86 M62 86 Q67 90 72 86"
                stroke={spec().ink}
                stroke-width="1.5"
                stroke-linecap="round"
                opacity="0.65"
              />
              {/* Wings */}
              <path
                class="sutradhar-pet-wing-left"
                d="M34 58 C25 66, 27 84, 38 89"
                fill={spec().washPrimary}
                stroke={spec().ink}
                stroke-width="2.2"
                stroke-linecap="round"
              />
              <path
                class="sutradhar-pet-wing-right"
                d="M86 58 C95 66, 93 84, 82 89"
                fill={spec().washPrimary}
                stroke={spec().ink}
                stroke-width="2.2"
                stroke-linecap="round"
              />
              {/* Feet */}
              <path d="M51 98 L49 103 M54 98 L54 103 M66 98 L66 103 M69 98 L71 103" stroke="#b45309" stroke-width="2.1" stroke-linecap="round" />
              <ellipse cx="44" cy="58" rx="4" ry="2.3" fill={spec().blush} fill-opacity="0.4" />
              <ellipse cx="76" cy="58" rx="4" ry="2.3" fill={spec().blush} fill-opacity="0.4" />
              {renderEyes(49, 71, 51, 3.8)}
              {/* Owl beak */}
              <path d="M57 55 L63 55 L60 61 Z" fill="#d97706" stroke={spec().ink} stroke-width="1.7" stroke-linejoin="round" />
              {renderGlassesIfComputerUse(49, 71, 51)}
            </g>
          </Match>

          {/* 3. NEKO — Atelier Calico Cat */}
          <Match when={props.designId === "neko"}>
            <g>
              {/* Swaying ink-dipped tail */}
              <path
                class="sutradhar-pet-tail"
                d="M78 92 C98 92, 104 71, 95 58 C91 52, 85 57, 89 65 C93 73, 88 84, 76 86"
                fill="none"
                stroke={spec().ink}
                stroke-width="5.5"
                stroke-linecap="round"
              />
              {/* Loaf body */}
              <path
                d="M36 73 C33 88, 40 99, 59 99 C78 99, 84 88, 80 73 Z"
                fill="#fffdf8"
                stroke={spec().ink}
                stroke-width="2.3"
              />
              {/* Calico patches */}
              <path d="M38 76 C45 73, 49 82, 43 90 C38 87, 36 82, 38 76 Z" fill={spec().washPrimary} />
              <path d="M72 75 C78 78, 80 86, 75 93 C69 90, 68 81, 72 75 Z" fill="#374151" fill-opacity="0.82" />
              {/* Ears */}
              <path class="sutradhar-pet-ear-left" d="M36 45 L31 23 L51 35 Z" fill={spec().washPrimary} stroke={spec().ink} stroke-width="2.3" stroke-linejoin="round" />
              <path class="sutradhar-pet-ear-right" d="M82 45 L87 23 L67 35 Z" fill="#374151" stroke={spec().ink} stroke-width="2.3" stroke-linejoin="round" />
              {/* Head */}
              <ellipse cx="59" cy="54" rx="26" ry="21" fill="#fffdf8" stroke={spec().ink} stroke-width="2.35" />
              <path d="M35 47 C42 35, 53 34, 56 44 C48 48, 40 50, 35 47 Z" fill={spec().washPrimary} />
              <path d="M82 48 C77 36, 67 35, 64 43 C70 48, 77 51, 82 48 Z" fill="#374151" fill-opacity="0.85" />
              {/* Whiskers */}
              <path
                d="M25 56 L36 58 M24 62 L36 62 M82 58 L93 56 M82 62 L94 62"
                stroke={spec().ink}
                stroke-width="1.6"
                stroke-linecap="round"
              />
              <ellipse cx="43" cy="61" rx="4.2" ry="2.4" fill={spec().blush} fill-opacity="0.45" />
              <ellipse cx="75" cy="61" rx="4.2" ry="2.4" fill={spec().blush} fill-opacity="0.45" />
              {renderEyes(47, 71, 55)}
              <path d="M57 59.5 L61 59.5 L59 62 Z" fill="#e07a68" stroke={spec().ink} stroke-width="1.4" />
              {renderMouth(59, 63.5)}
              {renderGlassesIfComputerUse(47, 71, 55)}
            </g>
          </Match>

          {/* 4. SHIBA — Sketchbook Shiba Pup */}
          <Match when={props.designId === "shiba"}>
            <g>
              {/* Curled donut tail */}
              <path
                class="sutradhar-pet-tail"
                d="M77 84 C94 82, 99 65, 87 60 C80 58, 78 67, 84 71"
                fill={`url(#wash-${uid})`}
                stroke={spec().ink}
                stroke-width="2.3"
                stroke-linecap="round"
              />
              {/* Body */}
              <path d="M39 72 C36 87, 42 99, 59 99 C76 99, 82 87, 78 72 Z" fill={`url(#wash-${uid})`} stroke={spec().ink} stroke-width="2.3" />
              <path d="M48 76 Q59 86 70 76 Q67 96 59 97 Q51 96 48 76 Z" fill="#fffdf8" />
              {/* Cobalt kerchief */}
              <path d="M42 72 Q59 81 76 72 L64 84 L59 79 L53 84 Z" fill="#2563eb" stroke={spec().ink} stroke-width="1.9" stroke-linejoin="round" />
              {/* Ears */}
              <path class="sutradhar-pet-ear-left" d="M36 43 L30 23 L50 34 Z" fill={`url(#wash-${uid})`} stroke={spec().ink} stroke-width="2.3" stroke-linejoin="round" />
              <path class="sutradhar-pet-ear-right" d="M82 43 L88 23 L68 34 Z" fill={`url(#wash-${uid})`} stroke={spec().ink} stroke-width="2.3" stroke-linejoin="round" />
              {/* Head */}
              <ellipse cx="59" cy="53" rx="26" ry="21.5" fill={`url(#wash-${uid})`} stroke={spec().ink} stroke-width="2.35" />
              {/* Shiba urajiro cream cheeks & brows */}
              <path d="M35 56 C41 51, 51 58, 59 58 C67 58, 77 51, 83 56 C81 68, 71 74, 59 74 C47 74, 37 68, 35 56 Z" fill="#fffdf8" />
              <ellipse cx="48" cy="45" rx="3.2" ry="1.9" fill="#fffdf8" />
              <ellipse cx="70" cy="45" rx="3.2" ry="1.9" fill="#fffdf8" />
              <ellipse cx="43" cy="61" rx="4.2" ry="2.4" fill={spec().blush} fill-opacity="0.45" />
              <ellipse cx="75" cy="61" rx="4.2" ry="2.4" fill={spec().blush} fill-opacity="0.45" />
              {renderEyes(48, 70, 53)}
              <ellipse cx="59" cy="59.5" rx="3.1" ry="2.2" fill={spec().ink} />
              {renderMouth(59, 63.5)}
              {renderGlassesIfComputerUse(48, 70, 53)}
            </g>
          </Match>

          {/* 5. TANUKI — Lotus-Leaf Tanuki */}
          <Match when={props.designId === "tanuki"}>
            <g>
              {/* Striped bushy tail */}
              <ellipse class="sutradhar-pet-tail" cx="88" cy="83" rx="14" ry="9" transform="rotate(-24 88 83)" fill={spec().washPrimary} stroke={spec().ink} stroke-width="2.2" />
              <path d="M84 76 L92 89 M90 73 L97 85" stroke={spec().ink} stroke-width="2.4" stroke-linecap="round" />
              {/* Round belly */}
              <ellipse cx="58" cy="82" rx="23" ry="18" fill={`url(#wash-${uid})`} stroke={spec().ink} stroke-width="2.3" />
              <ellipse cx="58" cy="84" rx="14" ry="12" fill="#f7f1e3" stroke={spec().ink} stroke-width="1.5" stroke-dasharray="3 2" />
              {/* Round ears */}
              <circle cx="38" cy="35" r="8" fill="#4a3728" stroke={spec().ink} stroke-width="2.2" />
              <circle cx="78" cy="35" r="8" fill="#4a3728" stroke={spec().ink} stroke-width="2.2" />
              {/* Head */}
              <ellipse cx="58" cy="54" rx="26" ry="21" fill={`url(#wash-${uid})`} stroke={spec().ink} stroke-width="2.35" />
              {/* Bandit eye patches */}
              <ellipse cx="46" cy="54" rx="8.5" ry="6.8" fill="#4a3728" />
              <ellipse cx="70" cy="54" rx="8.5" ry="6.8" fill="#4a3728" />
              {/* Lotus leaf on head */}
              <path
                d="M43 32 C49 21, 67 21, 73 32 C65 35, 51 35, 43 32 Z"
                fill="#529460"
                stroke={spec().ink}
                stroke-width="2"
                stroke-linejoin="round"
              />
              <path d="M58 24 L58 34" stroke={spec().ink} stroke-width="1.6" stroke-linecap="round" />
              <circle cx="46" cy="54" r="3.4" fill="#fffdf8" />
              <circle cx="70" cy="54" r="3.4" fill="#fffdf8" />
              {renderEyes(46, 70, 54, 2.3)}
              <ellipse cx="58" cy="60" rx="2.8" ry="2" fill={spec().ink} />
              {renderMouth(58, 64)}
              {renderGlassesIfComputerUse(46, 70, 54)}
            </g>
          </Match>

          {/* 6. USAGI — Moon-Ink Lop Bunny */}
          <Match when={props.designId === "usagi"}>
            <g>
              {/* Cotton puff tail */}
              <circle cx="81" cy="91" r="7.5" fill="#fffdf9" stroke={spec().ink} stroke-width="2" />
              {/* Velvet lop/perked ears */}
              <path
                class="sutradhar-pet-ear-left"
                d={
                  mood() === "listening"
                    ? "M45 38 C38 14, 26 14, 32 39 Z"
                    : "M38 42 C22 44, 19 70, 29 74 C35 76, 39 58, 42 46 Z"
                }
                fill="#fffaf9"
                stroke={spec().ink}
                stroke-width="2.25"
                stroke-linejoin="round"
              />
              <path
                class="sutradhar-pet-ear-right"
                d={
                  mood() === "listening"
                    ? "M71 38 C78 14, 90 14, 84 39 Z"
                    : "M78 42 C94 44, 97 70, 87 74 C81 76, 77 58, 74 46 Z"
                }
                fill="#fffaf9"
                stroke={spec().ink}
                stroke-width="2.25"
                stroke-linejoin="round"
              />
              {/* Body */}
              <path d="M40 72 C37 88, 44 99, 58 99 C72 99, 79 88, 76 72 Z" fill="#fffdf9" stroke={spec().ink} stroke-width="2.25" />
              {/* Sakura collar ribbon */}
              <path d="M46 74 Q58 80 70 74" stroke={spec().accent} stroke-width="3" stroke-linecap="round" />
              <circle cx="58" cy="77" r="3" fill="#fbbf24" stroke={spec().ink} stroke-width="1.5" />
              {/* Head */}
              <ellipse cx="58" cy="56" rx="24" ry="20" fill="#fffdf9" stroke={spec().ink} stroke-width="2.3" />
              <ellipse cx="43" cy="61" rx="4.8" ry="2.7" fill={spec().blush} fill-opacity="0.5" />
              <ellipse cx="73" cy="61" rx="4.8" ry="2.7" fill={spec().blush} fill-opacity="0.5" />
              {renderEyes(47, 69, 56)}
              <path d="M56.5 60 L59.5 60 L58 62.2 Z" fill={spec().accent} />
              {renderMouth(58, 64)}
              {renderGlassesIfComputerUse(47, 69, 56)}
            </g>
          </Match>

          {/* 7. TATSU — Paper-Cloud Pocket Dragon */}
          <Match when={props.designId === "tatsu"}>
            <g>
              {/* Paper cloud base */}
              <path
                d="M28 94 C22 94, 20 85, 28 84 C31 78, 42 78, 46 83 C52 77, 66 77, 71 83 C78 79, 88 82, 89 88 C96 89, 95 97, 86 97 L30 97 Z"
                fill="#fffdf8"
                stroke={spec().ink}
                stroke-width="2"
                stroke-linejoin="round"
              />
              {/* Coiled dragon tail */}
              <path
                class="sutradhar-pet-tail"
                d="M76 80 C95 76, 101 56, 89 48 C83 45, 80 53, 86 58"
                fill="none"
                stroke={spec().washPrimary}
                stroke-width="6"
                stroke-linecap="round"
              />
              <path
                class="sutradhar-pet-tail"
                d="M76 80 C95 76, 101 56, 89 48"
                fill="none"
                stroke={spec().ink}
                stroke-width="2.1"
                stroke-linecap="round"
              />
              {/* Body */}
              <path d="M43 68 C41 80, 46 88, 58 88 C70 88, 75 80, 73 68 Z" fill={`url(#wash-${uid})`} stroke={spec().ink} stroke-width="2.25" />
              {/* Tiny antlers & dorsal fin */}
              <path d="M45 35 L40 22 M43 28 L36 27 M71 35 L76 22 M73 28 L80 27" stroke="#b45309" stroke-width="2.4" stroke-linecap="round" />
              {/* Head */}
              <path
                d="M35 52 C35 36, 81 36, 81 52 C81 65, 70 71, 58 71 C46 71, 35 65, 35 52 Z"
                fill={`url(#wash-${uid})`}
                stroke={spec().ink}
                stroke-width="2.3"
              />
              {/* Flowing ink whiskers */}
              <path d="M35 59 C24 57, 21 64, 26 68 M81 59 C92 57, 95 64, 90 68" stroke={spec().accent} stroke-width="1.9" stroke-linecap="round" fill="none" />
              <ellipse cx="44" cy="60" rx="4" ry="2.3" fill={spec().blush} fill-opacity="0.45" />
              <ellipse cx="72" cy="60" rx="4" ry="2.3" fill={spec().blush} fill-opacity="0.45" />
              {renderEyes(47, 69, 53)}
              {renderMouth(58, 62.5)}
              {renderGlassesIfComputerUse(47, 69, 53)}
            </g>
          </Match>

          {/* 8. KAME — Bonsai Moss Terrapin */}
          <Match when={props.designId === "kame"}>
            <g>
              {/* Bonsai sprout on shell */}
              <path class="sutradhar-pet-ear-left" d="M56 42 Q55 28 56 24" stroke="#3f6212" stroke-width="2.2" stroke-linecap="round" />
              <path class="sutradhar-pet-ear-left" d="M56 26 C47 20, 43 28, 55 30 Z" fill="#84cc16" stroke={spec().ink} stroke-width="1.8" />
              <path class="sutradhar-pet-ear-right" d="M56 25 C65 18, 70 26, 57 29 Z" fill="#65a30d" stroke={spec().ink} stroke-width="1.8" />
              {/* Crosshatched dome shell */}
              <path
                d="M27 78 C28 50, 42 40, 58 40 C74 40, 88 50, 89 78 Z"
                fill={`url(#wash-${uid})`}
                stroke={spec().ink}
                stroke-width="2.4"
                stroke-linejoin="round"
              />
              <path
                d="M42 46 L38 77 M58 40 L58 77 M74 46 L78 77 M31 62 L85 62"
                stroke={spec().ink}
                stroke-width="1.6"
                opacity="0.65"
              />
              <rect x="25" y="76" width="66" height="7" rx="3.5" fill="#efe4c8" stroke={spec().ink} stroke-width="2" />
              {/* Legs */}
              <ellipse cx="38" cy="90" rx="7" ry="6" fill="#b7c68b" stroke={spec().ink} stroke-width="2.1" />
              <ellipse cx="76" cy="90" rx="7" ry="6" fill="#b7c68b" stroke={spec().ink} stroke-width="2.1" />
              {/* Cute peeking head */}
              <ellipse cx="88" cy="66" rx="14" ry="12" fill="#c9d6a1" stroke={spec().ink} stroke-width="2.25" />
              <ellipse cx="94" cy="70" rx="3.4" ry="2" fill={spec().blush} fill-opacity="0.5" />
              {renderEyes(84, 94, 63, 2.6)}
              {renderMouth(89, 71)}
            </g>
          </Match>

          {/* 9. KOTORI — Origami-Wing Songbird */}
          <Match when={props.designId === "kotori"}>
            <g>
              {/* Tail feathers */}
              <path class="sutradhar-pet-tail" d="M78 79 L98 69 L94 84 Z" fill={spec().washPrimary} stroke={spec().ink} stroke-width="2.1" stroke-linejoin="round" />
              {/* Round puffball body */}
              <circle cx="56" cy="64" r="28" fill={`url(#wash-${uid})`} stroke={spec().ink} stroke-width="2.35" />
              {/* Warm marigold & cream breast */}
              <path d="M36 68 C42 58, 70 58, 76 68 C73 84, 65 92, 56 92 C47 92, 39 84, 36 68 Z" fill="#fffbeb" />
              <ellipse cx="56" cy="69" rx="13" ry="7" fill="#fde68a" fill-opacity="0.7" />
              {/* Crown feather */}
              <path class="sutradhar-pet-ear-left" d="M54 36 C51 24, 60 22, 60 35" fill={spec().washPrimary} stroke={spec().ink} stroke-width="2.1" stroke-linecap="round" />
              {/* Origami-styled sketched wing */}
              <path class="sutradhar-pet-wing-left" d="M31 62 L21 73 L36 77 Z" fill="#38bdf8" stroke={spec().ink} stroke-width="2.1" stroke-linejoin="round" />
              {/* Legs */}
              <path d="M50 92 L48 101 M62 92 L64 101" stroke="#d97706" stroke-width="2.1" stroke-linecap="round" />
              <ellipse cx="42" cy="62" rx="4" ry="2.3" fill={spec().blush} fill-opacity="0.45" />
              <ellipse cx="70" cy="62" rx="4" ry="2.3" fill={spec().blush} fill-opacity="0.45" />
              {renderEyes(45, 67, 56, 3.1)}
              {/* Chirping beak */}
              <path d="M53 59 L59 59 L56 64 Z" fill="#f59e0b" stroke={spec().ink} stroke-width="1.7" stroke-linejoin="round" />
              {renderGlassesIfComputerUse(45, 67, 56)}
            </g>
          </Match>

          {/* 10. KODAMA — Lantern Ink Sprite */}
          <Match when={props.designId === "kodama"}>
            <g>
              {/* Soft vellum cloak body */}
              <path
                d="M60 24 C40 24, 33 42, 35 64 C36 81, 31 94, 41 96 C47 97, 51 91, 56 95 C60 98, 65 92, 71 96 C79 98, 84 85, 83 64 C85 42, 80 24, 60 24 Z"
                fill="#fffdf6"
                stroke={spec().ink}
                stroke-width="2.35"
                stroke-linejoin="round"
              />
              {/* Subtle fountain-pen nib crest on forehead */}
              <path d="M60 31 L56 38 L60 42 L64 38 Z" fill="#fbbf24" stroke={spec().ink} stroke-width="1.5" />
              {/* Miniature glowing paper lantern held on side */}
              <g class="sutradhar-pet-tail">
                <path d="M81 66 L94 61" stroke={spec().ink} stroke-width="2" stroke-linecap="round" />
                <line x1="94" y1="61" x2="94" y2="68" stroke={spec().ink} stroke-width="1.6" />
                <ellipse cx="94" cy="75" rx="7.5" ry="9" fill="#fde68a" stroke={spec().ink} stroke-width="1.9" />
                <circle cx="94" cy="75" r="3.5" fill="#f59e0b" />
              </g>
              <ellipse cx="45" cy="60" rx="4.4" ry="2.5" fill={spec().blush} fill-opacity="0.38" />
              <ellipse cx="73" cy="60" rx="4.4" ry="2.5" fill={spec().blush} fill-opacity="0.38" />
              {renderEyes(48, 70, 54, 3.6)}
              {renderMouth(59, 63)}
              {renderGlassesIfComputerUse(48, 70, 54)}
            </g>
          </Match>
        </Switch>
      </g>

      {/* Hand-drawn marginalia status doodles around the pet */}
      <Show when={mood() === "thinking"}>
        <g class="sutradhar-pet-doodle-float" stroke={spec().ink} stroke-width="1.7" fill="#fffdf8">
          <circle cx="92" cy="34" r="2.3" />
          <circle cx="99" cy="25" r="3.6" />
          <path d="M98 14 C103 9, 113 11, 112 18 C111 23, 101 23, 98 18 Z" />
        </g>
      </Show>

      <Show when={mood() === "speaking"}>
        <g class="sutradhar-pet-doodle-float" stroke={spec().accent} stroke-width="2" stroke-linecap="round" fill="none">
          <path d="M92 36 Q98 31 96 24" />
          <path d="M100 41 Q108 34 105 23" />
          <circle cx="96" cy="21" r="1.8" fill={spec().accent} />
        </g>
      </Show>

      <Show when={mood() === "listening"}>
        <g class="sutradhar-pet-sonic-rings" stroke="#2563eb" stroke-width="1.8" stroke-linecap="round" fill="none">
          <path d="M16 48 Q10 58 16 68" />
          <path d="M10 42 Q2 58 10 74" opacity="0.65" />
          <path d="M104 48 Q110 58 104 68" />
          <path d="M110 42 Q118 58 110 74" opacity="0.65" />
        </g>
      </Show>

      <Show when={mood() === "happy"}>
        <g class="sutradhar-pet-doodle-float" stroke="#d97706" stroke-width="1.8" stroke-linecap="round">
          <path d="M22 28 L24 22 L26 28 L32 30 L26 32 L24 38 L22 32 L16 30 Z" fill="#fde68a" />
          <path d="M96 24 L97.5 19 L99 24 L104 25.5 L99 27 L97.5 32 L96 27 L91 25.5 Z" fill="#fde68a" />
        </g>
      </Show>

      <Show when={mood() === "computer_use"}>
        <g class="sutradhar-pet-doodle-float">
          <path
            d="M94 20 L108 27 L101 30 L104 37 L100 39 L97 32 L92 36 Z"
            fill="#2563eb"
            stroke="#fffdf8"
            stroke-width="1.6"
            stroke-linejoin="round"
          />
        </g>
      </Show>
    </svg>
  )
}
