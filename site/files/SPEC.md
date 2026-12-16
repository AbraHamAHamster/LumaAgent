# Luma 1

Luma is a 14,893-parameter feed-forward word predictor trained from scratch on
218 original lines in songs.txt and 25 example responses in topics.txt. It is an art experiment. Its purpose is
to complete short phrases, and it can repeat training examples verbatim.
It cannot answer general questions or give reliable facts.

## Tokenization and inference

Lowercase ASCII words in vocabulary order, one per line. ID 0 is left padding
and unknown words, ID 1 is end of line. Each line is independent. Take the
last four word IDs, concatenate four 8-dimensional embeddings, multiply by
A, add a, apply tanh, multiply by B, add b. Ignore padding at sampling time.
The offline JavaScript decoder samples from the 14 highest logits using temperature.
At temperature zero both decoders use argmax. Stop at end or 20 new tokens.

## Weights

Little endian. ASCII LUM1 then uint16 context, embedding, hidden and vocabulary
sizes (4,8,26,401). Each row-major tensor starts with one float32 scale
followed by signed int8 values. Multiply values by the scale to decode.
Order W[401,8], A[32,26], a[26], B[26,401], b[401].
See train.py for the entire fitting procedure. Small floating point differences
between machines can affect retraining. Use the distributed weights for replay.
With NumPy 2.3.5, run python3 train.py to rebuild vocab.txt and weights.bin.
On a little-endian machine run cc -O2 run.c -lm -o run and ./run the moon
from this directory. Expected completion is "is a window we leave open at night".

The web terminal adds top-p sampling and a repetition penalty. Raw mode uses
four word IDs. Chat mode matches words against the topic column of topics.txt
and holds one learned topic ID alongside the last three generated word IDs.
The model predicts each word. It has no long-term memory. Unrecognized
questions get a help message. The terminal never sends prompts to an API.
