import type { Embedder } from "./types.js";

/**
 * Default: multilingual-e5-small running in-process via transformers.js. Free, no API key,
 * ~120 MB model downloaded on first use. 384 dims. e5 expects "query: " / "passage: " prefixes.
 */
export class LocalEmbedder implements Embedder {
  readonly name = "local:multilingual-e5-small";
  readonly dim = 384;
  private pipe?: Promise<(t: string[], o: object) => Promise<{ tolist(): number[][] }>>;

  async embed(texts: string[], kind: "query" | "passage") {
    this.pipe ??= import("@huggingface/transformers").then(
      (m) => m.pipeline("feature-extraction", "Xenova/multilingual-e5-small") as never,
    );
    const pipe = await this.pipe;
    const out: number[][] = [];
    for (let i = 0; i < texts.length; i += 16) {
      const batch = texts.slice(i, i + 16).map((t) => `${kind}: ${t}`);
      const res = await pipe(batch, { pooling: "mean", normalize: true });
      out.push(...res.tolist());
    }
    return out;
  }
}

/** Optional hosted provider. Written against Voyage's documented REST API; not exercised in this repo's tests. */
export class VoyageEmbedder implements Embedder {
  readonly name: string;
  readonly dim: number;
  constructor(
    private apiKey = process.env.VOYAGE_API_KEY ?? "",
    private model = process.env.VOYAGE_MODEL ?? "voyage-3.5",
    dim = Number(process.env.VOYAGE_DIM ?? 512),
  ) {
    if (!apiKey) throw new Error("VOYAGE_API_KEY is required when EMBEDDER=voyage");
    this.dim = dim;
    this.name = `voyage:${model}:${dim}`;
  }
  async embed(texts: string[], kind: "query" | "passage") {
    const out: number[][] = [];
    for (let i = 0; i < texts.length; i += 64) {
      const res = await fetch("https://api.voyageai.com/v1/embeddings", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${this.apiKey}` },
        body: JSON.stringify({
          input: texts.slice(i, i + 64),
          model: this.model,
          input_type: kind === "query" ? "query" : "document",
          output_dimension: this.dim,
        }),
      });
      if (!res.ok) throw new Error(`Voyage ${res.status}: ${await res.text()}`);
      const json = (await res.json()) as { data: { embedding: number[] }[] };
      out.push(...json.data.map((d) => d.embedding));
    }
    return out;
  }
}

export function makeEmbedder(kind = process.env.EMBEDDER ?? "local"): Embedder {
  return kind === "voyage" ? new VoyageEmbedder() : new LocalEmbedder();
}
