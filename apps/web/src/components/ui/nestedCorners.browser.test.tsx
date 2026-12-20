import { expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { ImageAnnotationOverlay } from "~/components/chat/ImageAnnotationOverlay";
import { Dialog, DialogPopup, DialogTitle } from "~/components/ui/dialog";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "~/components/ui/menu";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { nestedCornerFaults } from "../../../test/nestedCorners";
import { render } from "../../../test/render";

const settled = () =>
  Promise.all(
    document.getAnimations().map((animation) => animation.finished.catch(() => undefined)),
  );

// regression: a control in a surface's corner sat in a radius that was not its own plus the gap
it("finds a surface whose radius is not the control's plus the gap", async () => {
  await using _screen = await render(
    <>
      <div className="flex w-fit rounded-md bg-popover p-2" data-slot="wrong">
        <button type="button" className="size-8 rounded-lg" />
      </div>
      <div className="flex w-fit bar-2 bg-popover" data-slot="right">
        <button type="button" className="size-8 rounded-lg" />
      </div>
    </>,
  );
  const faults = nestedCornerFaults();
  expect(faults).toHaveLength(4);
  expect(faults.every((fault) => fault.includes("of wrong:"))).toBe(true);
});

it("keeps the picture editor's toolbar concentric with its buttons", async () => {
  await using _screen = await render(
    <div className="relative h-100 w-200">
      <ImageAnnotationOverlay
        target={{
          file: new File([], "shot.png", { type: "image/png" }),
          name: "shot.png",
          mimeType: "image/png",
          save: async () => null,
        }}
        onStatusChange={() => {}}
        onSaved={() => {}}
        onExit={() => {}}
      />
    </div>,
  );
  await expect.element(page.getByRole("button", { name: "Done" })).toBeVisible();
  expect(nestedCornerFaults()).toEqual([]);
});

it("keeps menus and selects concentric with their rows", async () => {
  await using screen = await render(
    <>
      <Menu>
        <MenuTrigger>Open menu</MenuTrigger>
        <MenuPopup>
          <MenuItem>First</MenuItem>
          <MenuItem>Last</MenuItem>
        </MenuPopup>
      </Menu>
      <Select defaultValue="a">
        <SelectTrigger aria-label="Choice">
          <SelectValue />
        </SelectTrigger>
        <SelectPopup>
          <SelectItem value="a">Alpha</SelectItem>
          <SelectItem value="b">Beta</SelectItem>
        </SelectPopup>
      </Select>
    </>,
  );
  await userEvent.click(screen.getByText("Open menu"));
  await expect.element(page.getByRole("menuitem", { name: "Last" })).toBeVisible();
  await settled();
  expect(nestedCornerFaults()).toEqual([]);
  await userEvent.keyboard("{Escape}");
  await userEvent.click(screen.getByRole("combobox", { name: "Choice" }));
  await expect.element(page.getByRole("option", { name: "Beta" })).toBeVisible();
  await settled();
  expect(nestedCornerFaults()).toEqual([]);
});

it("keeps a dialog concentric with its close button", async () => {
  await using _screen = await render(
    <Dialog open>
      <DialogPopup>
        <DialogTitle>Title</DialogTitle>
      </DialogPopup>
    </Dialog>,
  );
  await expect.element(page.getByRole("dialog")).toBeVisible();
  await settled();
  expect(nestedCornerFaults()).toEqual([]);
});
