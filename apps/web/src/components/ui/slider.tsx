import { Slider as SliderPrimitive } from "@base-ui/react/slider";

import { cn } from "~/lib/utils";

/** The thumb's width in pixels; dots and the rail's ends are laid out from its center. */
const THUMB = 30;

/**
 * Picks one of a few named steps on a rail as thick as a finger. The rail behind the thumb is
 * alive, each step in its own way: see "How hard it thinks" in relay-skin.css.
 */
function StepSlider({
  label,
  steps,
  value,
  disabled = false,
  onValueChange,
}: {
  label: string;
  steps: ReadonlyArray<string>;
  /** Index into `steps`. */
  value: number;
  disabled?: boolean;
  onValueChange: (index: number) => void;
}) {
  const last = Math.max(1, steps.length - 1);
  return (
    <SliderPrimitive.Root
      data-slot="step-slider"
      min={0}
      max={last}
      step={1}
      value={value}
      disabled={disabled}
      // The rail runs the row's full width, and the thumb stops flush with its ends.
      thumbAlignment="edge"
      onValueChange={(next) => onValueChange(Array.isArray(next) ? (next[0] ?? 0) : next)}
    >
      <SliderPrimitive.Control className="flex h-10 w-full cursor-pointer touch-none items-center select-none data-disabled:cursor-default data-disabled:opacity-64">
        <SliderPrimitive.Track className="effort-rail relative h-6 w-full rounded-full">
          {value === 0 ? <span aria-hidden className="effort-ember" /> : null}
          <SliderPrimitive.Indicator className="overflow-hidden rounded-full transition-[width] duration-200 ease-out motion-reduce:transition-none">
            {/* Counted from the top, so the hardest step is always the liveliest. */}
            <span
              key={value}
              aria-hidden
              className="effort-life absolute inset-0"
              data-from-top={Math.min(4, last - value)}
            />
          </SliderPrimitive.Indicator>
          {steps.map((step, index) => (
            <span
              key={step}
              aria-hidden
              className={cn(
                "absolute top-1/2 size-1 -translate-1/2 rounded-full transition-colors duration-200",
                index <= value ? "bg-white/55" : "bg-foreground/35",
              )}
              style={{
                insetInlineStart: `calc(${THUMB / 2}px + (100% - ${THUMB}px) * ${index / last})`,
              }}
            />
          ))}
          <SliderPrimitive.Thumb
            aria-label={label}
            getAriaValueText={(_, index) => steps[index] ?? ""}
            className="effort-thumb rounded-full bg-white outline-none transition-[inset-inline-start] duration-200 ease-out has-focus-visible:ring-2 has-focus-visible:ring-inset has-focus-visible:ring-primary motion-reduce:transition-none"
            style={{ width: THUMB, height: THUMB }}
          />
        </SliderPrimitive.Track>
      </SliderPrimitive.Control>
    </SliderPrimitive.Root>
  );
}

export { StepSlider };
