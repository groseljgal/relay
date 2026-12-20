import type { DeviceShapeProfile } from "@t3tools/client-runtime/device/shape-profile";
import type { DeviceScreenSize } from "@t3tools/client-runtime/device/stream";
import type { CSSProperties, ReactNode } from "react";

/** Parts of a device in its own points, held upright. */
export interface DeviceBodySize {
  /** The screen's short side. */
  readonly width: number;
  readonly corner: number;
  /** From the screen to the outside: black glass, then metal. */
  readonly bezel: number;
  readonly rim: number;
  /** The Dynamic Island, centred, by its width, height and distance from the top. */
  readonly island?: readonly [width: number, height: number, top: number];
  readonly buttons?: boolean;
  /** The status bar's height, where the screen inside starts below it. */
  readonly statusBar?: number;
}

const PHONE = { bezel: 9, rim: 5, buttons: true } as const;
const ISLAND = [126, 37, 14] as const;

/**
 * iPhones by the pixels their screen streams, which tells them apart whatever a simulator is named.
 * The measures are the devices' own: a 17 Pro is 71.9mm wide around a 66.6mm screen of 402 points.
 */
export const IPHONES = {
  1170: { width: 390, corner: 47, bezel: 13, rim: 5, buttons: true },
  1179: { width: 393, corner: 55, ...PHONE, island: ISLAND },
  1206: { width: 402, corner: 62, ...PHONE, island: ISLAND },
  1260: { width: 420, corner: 62, ...PHONE, island: ISLAND },
  1290: { width: 430, corner: 55, ...PHONE, island: ISLAND },
  1320: { width: 440, corner: 62, ...PHONE, island: ISLAND },
} as const satisfies Record<number, DeviceBodySize>;

export function deviceBody(profile: DeviceShapeProfile, screen: DeviceScreenSize): DeviceBodySize {
  if (profile.id.endsWith("tablet")) return { width: 1032, corner: 30, bezel: 34, rim: 7 };
  const short = Math.min(screen.width, screen.height);
  const long = Math.max(screen.width, screen.height);
  if (profile.id !== "ios-phone") return { width: 412, corner: 36, bezel: 9, rim: 5 };
  const known: Readonly<Record<number, DeviceBodySize>> = IPHONES;
  // An unknown iPhone: the ones with a home button have square screens.
  return known[short] ?? { width: 400, corner: short / long > 0.5 ? 0 : 47, ...PHONE };
}

/** How far the body reaches past the screen on each side, as a share of the screen's short side. */
export const deviceBodyReach = (body: DeviceBodySize) => (body.bezel + body.rim) / body.width;

/** The buttons of an iPhone, down its sides as shares of the body's height. */
const BUTTONS = [
  { side: "left", from: 0.175, length: 0.034 },
  { side: "left", from: 0.243, length: 0.066 },
  { side: "left", from: 0.325, length: 0.066 },
  { side: "right", from: 0.268, length: 0.106 },
] as const;

interface DeviceBodyProps {
  readonly body: DeviceBodySize;
  /** The screen inside on this display, in CSS pixels, held upright. */
  readonly shortSide: number;
  readonly longSide: number;
  /** Degrees the device is turned by. */
  readonly rotation: number;
}

/** Lays the upright body around its parent, which is the screen, and turns it with the device. */
function uprightBody({ body, shortSide, longSide, rotation }: DeviceBodyProps) {
  const scale = shortSide / body.width;
  const reach = (body.bezel + body.rim) * scale;
  const above = reach + (body.statusBar ?? 0) * scale;
  const height = above + longSide + reach;
  const middle = above + longSide / 2;
  const style: CSSProperties = {
    width: shortSide + 2 * reach,
    height,
    left: `calc(50% - ${shortSide / 2 + reach}px)`,
    top: `calc(50% - ${middle}px)`,
    transformOrigin: `50% ${middle}px`,
    rotate: `${rotation}deg`,
  };
  return { scale, reach, height, style };
}

/** Metal and glass, behind the screen. */
export function DeviceShell({
  statusBarColor,
  ...props
}: DeviceBodyProps & { readonly statusBarColor?: string | undefined }) {
  const { body } = props;
  const { scale, reach, height, style } = uprightBody(props);
  return (
    <div aria-hidden className="pointer-events-none absolute" style={style}>
      {body.buttons
        ? BUTTONS.map(({ side, from, length }) => (
            <span
              key={`${side}${from}`}
              className="device-button absolute"
              style={{
                [side]: -2 * scale,
                top: from * height,
                width: 4 * scale,
                height: length * height,
                borderRadius: 2 * scale,
              }}
            />
          ))
        : null}
      <span
        className="device-metal absolute inset-0"
        style={{ borderRadius: (body.corner + body.bezel + body.rim) * scale }}
      />
      <span
        className="absolute bg-black"
        style={{
          inset: body.rim * scale,
          borderRadius: (body.corner + body.bezel) * scale,
        }}
      />
      {body.statusBar ? (
        <span
          className="absolute"
          style={{
            inset: reach,
            borderRadius: body.corner * scale,
            background: statusBarColor,
          }}
        />
      ) : null}
    </div>
  );
}

/** The Dynamic Island, in front of the screen. */
export function DeviceIsland(props: DeviceBodyProps) {
  const { island } = props.body;
  if (!island) return null;
  const { scale, reach, style } = uprightBody(props);
  const [width, height, top] = island;
  return (
    <div aria-hidden className="pointer-events-none absolute" style={style}>
      <span
        className="absolute rounded-full bg-black"
        style={{
          width: width * scale,
          height: height * scale,
          top: reach + top * scale,
          left: `calc(50% - ${(width * scale) / 2}px)`,
        }}
      />
    </div>
  );
}

/**
 * The device around its streamed screen. It only draws: the screen inside keeps its own box, so a
 * touch lands where the picture shows it.
 */
export function DeviceBody({
  children,
  ...props
}: DeviceBodyProps & { readonly children: ReactNode }) {
  return (
    <>
      <DeviceShell {...props} />
      <div
        className="absolute inset-0 overflow-hidden bg-black"
        style={{ borderRadius: props.body.corner * (props.shortSide / props.body.width) }}
      >
        {children}
      </div>
      <DeviceIsland {...props} />
    </>
  );
}
