import { Slider as SliderPrimitive } from "@base-ui/react/slider";

/** Picks one of a few named steps. A dot marks each step. */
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
      <SliderPrimitive.Control className="flex h-7 w-full cursor-pointer touch-none items-center select-none data-disabled:cursor-default data-disabled:opacity-64">
        <SliderPrimitive.Track className="relative h-1.5 w-full rounded-full bg-foreground/[0.12]">
          <SliderPrimitive.Indicator className="rounded-full bg-primary transition-[width] duration-quick ease-out motion-reduce:transition-none" />
          {steps.map((step, index) =>
            index === 0 || index === last ? null : (
              <span
                key={step}
                aria-hidden
                className={
                  index <= value
                    ? "absolute top-1/2 size-1 -translate-1/2 rounded-full bg-white/60"
                    : "absolute top-1/2 size-1 -translate-1/2 rounded-full bg-foreground/30"
                }
                // Where the 18px thumb's center stops for this step.
                style={{ insetInlineStart: `calc(9px + (100% - 18px) * ${index / last})` }}
              />
            ),
          )}
          <SliderPrimitive.Thumb
            aria-label={label}
            getAriaValueText={(_, index) => steps[index] ?? ""}
            className="size-4.5 rounded-full border border-black/15 bg-white bg-clip-padding shadow-sm outline-none transition-[inset-inline-start] duration-quick ease-out has-focus-visible:ring-2 has-focus-visible:ring-inset has-focus-visible:ring-primary motion-reduce:transition-none"
          />
        </SliderPrimitive.Track>
      </SliderPrimitive.Control>
    </SliderPrimitive.Root>
  );
}

export { StepSlider };
