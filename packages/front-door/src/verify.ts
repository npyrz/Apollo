import {
  SkillRequestSignatureVerifier,
  TimestampVerifier,
} from "ask-sdk-express-adapter";
import type { Verify } from "./server.js";

/** Amazon's own checks: the certificate, the signature, then the time. */
export function amazonVerify(): Verify {
  const signature = new SkillRequestSignatureVerifier();
  const time = new TimestampVerifier();
  return async (body, headers) => {
    await signature.verify(body, headers);
    await time.verify(body);
  };
}
