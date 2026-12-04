// scale/view.ts — how a silhouette maps onto real meters in a given view.
//
// A drawing's bounding box rarely matches every published number at once, and
// that's not an error: a tank's height is measured to the turret roof (the
// antennas don't count), a pterosaur's length depends on whether its neck is
// up or stretched forward. What MUST hold is that one published dimension runs
// exactly edge to edge in the drawing. We scale by that one; the other axis
// follows the art's own aspect, appendages and pose included.
//
// By default that's length, and the loader expects the other axis to agree
// too (the drift warning). `artExtent` on an item names a different spanning
// dimension per view, and tells the loader the other axis is free to differ.
import type { Item } from "../data/schema";
import type { Projection } from "./ppm";

export type ArtView = "side" | "top";
export type ExtentDim = "length" | "height" | "width";

type ViewItem = Pick<
  Item,
  "length" | "height" | "width" | "bboxAspect" | "topAspect" | "artExtent"
>;

/** The real dimension that spans the drawing edge to edge in this view. */
export const extentDim = (item: ViewItem, view: ArtView): ExtentDim =>
  item.artExtent?.[view] ?? "length";

export const viewAspect = (item: ViewItem, view: ArtView): number =>
  view === "top" ? item.topAspect : item.bboxAspect;

/**
 * Drawn box in meters (along the ground × up the screen), scaled so the
 * spanning dimension is exact. Uniform scale: the art is never stretched.
 */
export function viewProjection(item: ViewItem, view: ArtView): Projection {
  const aspect = viewAspect(item, view);
  const dim = extentDim(item, view);
  if (dim === "length") {
    return { along: item.length, across: item.length / aspect, aspect };
  }
  const across = item[dim];
  return { along: across * aspect, across, aspect };
}
