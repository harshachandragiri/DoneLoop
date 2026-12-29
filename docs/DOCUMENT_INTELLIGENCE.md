# Document Intelligence

> This is an early design from the start of the project, and the app changed while we built it. For how DoneLoop works today, read the [technical overview](TECHNICAL_OVERVIEW.md).

## 1. Format support

| Format | Route | Citation unit |
|---|---|---|
| PDF with a text layer | Sarvam Parse with `digital_text=true` | Page |
| Scanned PDF | Sarvam Parse (OCR) | Page |
| PNG, JPG | Sarvam Parse; the original is kept for image questions | Image |
| DOCX | Converted to PDF by LibreOffice, then parsed | Page of the converted PDF |
| PPTX | Converted to PDF by LibreOffice, then parsed | Slide |
| TXT | Read directly | Line range |

DOCX has no fixed pages, so even though Sarvam accepts it, converting first gives stable page numbers that match the preview. Conversion can change layout; the preview shows the converted file and offers the original for download.

Handwriting is supported by the provider but accuracy varies. Text from handwriting is labelled as such, and the learner can compare it with the image.

## 2. Pipeline

| Step | Action | Checkpoint | If it fails |
|---|---|---|---|
| 1 Validate | Type, size, encryption, page count, SHA-256 | Version row | `rejected` with reason, no retry |
| 2 Convert | DOCX or PPTX to PDF | Object key | One retry, then `failed` |
| 3 Split | Ranges of up to 20 pages | Range list | – |
| 4 Extract | One parse job per range, up to 3 in parallel | Pages per range | Transient errors retried per range |
| 5 Normalise | Restore page offsets, build blocks and sections | Page rows | `failed` |
| 6 Chunk | Section 3 | Chunk rows | `failed` |
| 7 Embed | Batches with token check | Rows per batch | Retried per batch |
| 8 Index | Count check, status change | `indexed` | Retried |

- The Sarvam `job_id` is saved as soon as it is returned, and submission uses an `Idempotency-Key`. A resumed run continues polling instead of paying again.
- If some pages fail, the document is indexed with a visible warning that lists them.
- **Fallback:** if parsing is unavailable and the PDF has a text layer, pypdf extracts plain text. The document is marked "Basic text only" and can be reprocessed.
- **Cancel:** no new work starts. A job already sent to Sarvam may still finish and be charged.
- **Reprocess:** creates a new version. The old one serves questions until the new one is indexed.
- Default page limit is 300 per document, to control cost.

## 3. Chunking

- Split at headings, then paragraphs. Target 400 tokens, maximum 700, overlap 60.
- A chunk never crosses a top-level section. It may cross a page, keeping both page numbers.
- Tables stay whole. Large ones are split by rows with the header repeated.
- Figures become a chunk made of caption and surrounding text, linked to the page image.
- The heading path is included in the embedded text but not in the quoted text.

These sizes are starting values, to be adjusted using retrieval measurements.

## 4. Retrieval

1. The server resolves scope: this user, chosen documents or collections, not deleted, current version.
2. Follow-up questions are rewritten as standalone questions.
3. Vector search and keyword search each return 30 candidates, merged by reciprocal rank fusion.
4. Neighbouring chunks are merged and near-duplicates removed. The best 8 are kept, with per-document limits when several documents are selected.
5. If evidence is too weak, the workflow answers "not found in your documents" without calling the answer model. The threshold is calibrated in Stage 5.

Postgres has no built-in full-text configuration for most Indian languages, so keyword search uses the `simple` configuration there and relies more on vectors.

## 5. Answers and citations

The model returns claims, each with chunk ids and a short quote. Code then checks that:

1. Each chunk id was among those supplied.
2. The quote appears in that chunk, after normalising spaces and punctuation.
3. Every factual claim has at least one valid citation.

Claims that fail are regenerated once, then removed. If none remain, the result is "not supported". A matching quote proves the source says those words. It does not prove the claim follows from them, so that is measured separately by the evaluation set.

**Images:** the image and question go to the vision model with any extracted text. Answers cite the image or page and are labelled "Interpreted from an image", because they cannot be checked by quote matching.

## 6. Lifecycle

| Action | Effect |
|---|---|
| Move, rename, tag | Metadata only. No job, no re-embedding |
| Trash | Excluded from retrieval immediately |
| Restore | Available immediately, no re-ingestion |
| Purge | Removes objects, pages, chunks and embeddings; citations become tombstones |
| Upload a duplicate | Offers the existing document; the learner may still keep a copy, which reuses the extraction |

Duplicates are detected only within one user's documents. Matching across users would reveal that someone else holds the same file.

Purging does not remove copies held by Sarvam, which follow its own retention period.
