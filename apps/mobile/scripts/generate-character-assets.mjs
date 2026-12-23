import { readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const mobileRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const assetRoot = path.join(mobileRoot, "assets", "energyos", "characters");
const outputPath = path.join(mobileRoot, "src", "features", "energy", "asset-registry.generated.ts");

async function findPngFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = await Promise.all(entries.map(async (entry) => {
    const absolutePath = path.join(directory, entry.name);
    if (entry.isDirectory()) return findPngFiles(absolutePath);
    return entry.isFile() && path.extname(entry.name).toLowerCase() === ".png"
      ? [absolutePath]
      : [];
  }));
  return files.flat();
}

const files = (await findPngFiles(assetRoot)).sort();
if (files.length === 0) {
  throw new Error(`No character artwork found under ${assetRoot}`);
}

const entries = files.map((absolutePath) => {
  const relativePath = path.relative(assetRoot, absolutePath).split(path.sep);
  const [collection, ...assetParts] = relativePath;
  const url = collection === "energies"
    ? `/energies/${assetParts.join("/")}`
    : `/assets/seasons/${assetParts.join("/")}`;
  const modulePath = `../../../assets/energyos/characters/${relativePath.join("/")}`;
  return `  ${JSON.stringify(url)}: require(${JSON.stringify(modulePath)}),`;
});

const generated = [
  "import type { ImageSourcePropType } from \"react-native\";",
  "",
  "export const CHARACTER_ASSETS: Record<string, ImageSourcePropType> = {",
  ...entries,
  "};",
  "",
].join("\n");

await writeFile(outputPath, generated);
console.log(`Generated ${files.length} static character asset references.`);
