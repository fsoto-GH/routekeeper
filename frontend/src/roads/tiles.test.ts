import { expect, it } from "vitest";
import { inTurn } from "./tiles";

it("never loads more than four at once, also when lookups run together or fail", async () => {
  let [now, most, done] = [0, 0, 0];
  const load = (k: number) => async () => {
    most = Math.max(most, ++now);
    await new Promise((go) => setTimeout(go, 1));
    now--;
    done++;
    if (k % 5 === 0) throw new Error("tiles 500");
    return k;
  };
  const lookup = () => Promise.allSettled(Array.from({ length: 10 }, (_, k) => inTurn(load(k))));
  await Promise.all([lookup(), lookup(), lookup()]);
  expect([most, now, done]).toEqual([4, 0, 30]);
  expect(await inTurn(load(1))).toBe(1);
});
