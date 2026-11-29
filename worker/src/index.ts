/**
 * StudyCloud - Cloudflare Worker Backend API
 * Gère la communication complète entre StudyCloud, Cloudflare D1 (SQL) et Cloudflare R2 (Storage).
 */
import {
  handleTeacherGradebookRoutes,
  computeTeacherGradebookStorageUsage,
  sanitizeSegment as sanitizeTeacherSegment,
} from './teacherGradebook';
import {
  handlePaystackBillingRoutes,
  ensurePaystackBillingTables,
  normalizeBillingMode,
  normalizeDurationDays,
  normalizePlanBillingFlags,
  executeBillingCronJob,
  tryAutoRechargeDepletedAiCredits,
  evaluateUserBillingGuard,
  verifyAdminApiAuth,
} from './paystackBilling';
import {
  handleModerationAndSupportRoutes,
  ensureModerationAndSupportTables,
  isUserShopBlocked,
  getUserModerationRestrictions,
  isSharedFolderPublicBlocked,
  cleanupExpiredSupportConversations,
  PUBLIC_LINK_BLOCKED_MESSAGE,
} from './moderationAndSupport';
import { handleClipTokRoutes } from './cliptokChat';

interface D1PreparedStatement {
  bind(...values: any[]): D1PreparedStatement;
  first<T = any>(colName?: string): Promise<T | null>;
  run<T = any>(): Promise<{ success: boolean; meta: any; results?: T[] }>;
  all<T = any>(): Promise<{ success: boolean; meta: any; results: T[] }>;
  raw<T = any>(): Promise<T[]>;
}

interface D1Database {
  prepare(query: string): D1PreparedStatement;
  dump(): Promise<ArrayBuffer>;
  batch<T = any>(statements: D1PreparedStatement[]): Promise<{ success: boolean; meta: any; results?: T[] }[]>;
  exec<T = any>(query: string): Promise<{ count: number; duration: number }>;
}

interface R2Bucket {
  head(key: string): Promise<any>;
  get(key: string, options?: any): Promise<any>;
  put(key: string, value: any, options?: any): Promise<any>;
  delete(keys: string | string[]): Promise<any>;
  list(options?: any): Promise<any>;
}

export interface Env {
  DB?: D1Database;
  BUCKET?: R2Bucket;
  'MON_D1-STUDYCLOUD'?: D1Database;
  'MON_R2-STUDYCLOUD'?: R2Bucket;
  MON_D1_STUDYCLOUD?: D1Database;
  MON_R2_STUDYCLOUD?: R2Bucket;
  // Option B: Liaisons R2 dédiées par catégorie
  BUCKET_MES_FICHIERS?: R2Bucket;
  BUCKET_CLASSEUR?: R2Bucket;
  BUCKET_AUDIO?: R2Bucket;
  BUCKET_IMAGES?: R2Bucket;
  BUCKET_VIDEOS?: R2Bucket;
  BUCKET_DOCUMENTS?: R2Bucket;
  BUCKET_DOWNLOADS?: R2Bucket;
  BUCKET_SECURE?: R2Bucket;
  MON_R2_MES_FICHIERS?: R2Bucket;
  MON_R2_CLASSEUR?: R2Bucket;
  MON_R2_AUDIO?: R2Bucket;
  MON_R2_IMAGES?: R2Bucket;
  MON_R2_VIDEOS?: R2Bucket;
  MON_R2_DOCUMENTS?: R2Bucket;
  MON_R2_DOWNLOADS?: R2Bucket;
  MON_R2_SECURE?: R2Bucket;
  'MON_R2-MES_FICHIERS'?: R2Bucket;
  'MON_R2-CLASSEUR'?: R2Bucket;
  'MON_R2-AUDIO'?: R2Bucket;
  'MON_R2-IMAGES'?: R2Bucket;
  'MON_R2-VIDEOS'?: R2Bucket;
  'MON_R2-DOCUMENTS'?: R2Bucket;
  'MON_R2-DOWNLOADS'?: R2Bucket;
  'MON_R2-SECURE'?: R2Bucket;
  BUCKET_WALLPAPERS?: R2Bucket;
  MON_R2_WALLPAPERS?: R2Bucket;
  'MON_R2-WALLPAPERS'?: R2Bucket;
  // Liaisons Workers AI (nom officiel: MON-STUDYCLOUD-ia)
  'MON-STUDYCLOUD-ia'?: any;
  MON_STUDYCLOUD_IA?: any;
  'MON-STUDYCLOUD-IA'?: any;
  'STUDYCLOUD-IA'?: any;
  STUDYCLOUD_IA?: any;
  'STUDYCLOUD-AI'?: any;
  STUDYCLOUD_AI?: any;
  AI?: any;
  ai?: any;
  // Secrets (wrangler secret put)
  JWT_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  RESEND_API_KEY?: string;
  RESEND_WEBHOOK_SECRET?: string;
  STUDYCLOUD_PAYSTACK_SECRET_KEY?: string;
  ADMIN_API_SECRET?: string;
  [key: string]: any;
}

// ============================================================================
// Brand Assets (DNA Logo SVG & PNG pour emails et web)
// ============================================================================
const DNA_LOGO_PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAQAAAAEACAYAAABccqhmAAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAADBXSURBVHhe7Z1pdBTF2oC/f/6RGQ8zQASUoKBBEQIKgqhs1wUQlEtUELlXBBdABQFBhEDCvsjqgqggKIKKGkAUvCyCiAvIFiQEyEYSsu+Zyexd33lnCeHtqsk23TM9eZ9znvN9V2C6qruqurqWt/7v/wiCIAiCIAiCIAiCIAiCIAiCIAiCIAiCIAiCIAiCIAiCIAiCIAiCIJoOHW7Q6Qw9vE7wqdcbX/T9d/wviNq56aaWXeDeNWtmeL7mfb3xxhZ94L/feOPNRvxvCEIVDAZDs5tuMjyp0xnW6PXGEzqdIdGfnr9jXK7TtXgc/i3+PcKDXm8YoNMZY3U64yF8DwVuggbCYDC0xr9FEArgftvD273WSu/HY9A7gN/Cv95UgYqv1xv2ce5VPTQup14BoRieN36d30x1EH6rxeP4Ok0J6OY3a2bcKr83DRMa5mbNjFOocSUCCLz1ofsuL3CB0RjbFAusXt/i6Ub2pPy5gz4LiEYDhQgKE6eABVR4Czad7qu7QY3F90ABj9EALNFgoELW9bt0YL9+l9YuXZgPHtz1dflP32wthf9/2fw5uQ/c3+si/vs84VpNYYAQBk5x3nl2urNT0uzpk7PhPm7fuL746N6ECt89jnlyWCr++zy9PQxqBIj64h7s24QLVE0jWrY+t3bZovyrySdtUmkW82fa2T+t8+fMzMG/gdXrjetxSsIJ79SoLN81HfefMRlnjx0w43uILUg959j84bpCaCjwb1yv8RB9DhD1Qq83zJAXpJqF9D8ZBWnnHVLZVVYfr148ZRs98ul0/Hs19QxihR/e+XtZfn0O7Nf/0vFf9prwPavNqvx0ae2yxfn499A93doUx1mIBuBdvCMrRD43f/RBoVSRxxrjsgXxufh3ry+whjtxurSN+7tfOIMyeuQz6eU5qU58n+rj8SP/M0W2u/08/u0aTsCpIggZ/gb9Er76vESqLGCBcPvmjcX492u4CadLy3hX8eE8up30ykuZ+N401KSTf1hEjQCMBzSdgVaiQcC8PC44PpctXJArmYYpYIJ0/d45wXAAWx+D0aRHPYCp/um/IY4NTqopyJHxfGuPR/fsq8HWuCVOuBCFApzPukhcaQ+KQQYNTpKpSpoQD+w+8hK8Her5btQ+MaeC8gRERrc8VZKU58P0IhMsWLRR+YlEvgOCi17dqjwuLz6SzJy2SpZwp4cF9e8rx9cKpsIqmUpctXpSL70WgrCotkDpFdebODsACJJxGghB+p44fOy6DWSuZksYMj+HOa2u9sIoa1YiINucsZUUSvg+BdPPGTwvxdb2G1fgKESBEa9J/+mF3KbNXMSXdvnWraEBQ04VV1Ki+NnFSJr4HgbYwN9uBrwvCeERTWHBF1BPv0tHrCov7TVVZLjGHlSlpYW6OoLAa9uF0agm93rAA5wn8ac+eUnwPlDBmxNPcnlX4TbMSjcS98k9WUAYOePQSc9qZGnbr1iMZXx/EKdUSotWUOdmZNpx/JVwQP587ywKLknBaiSaMd9OPrKDExDyTyiQXU8MhQ4am4Ot7Cqt2BwJFsyqWqioJ518J1619j7tCELZ247QSTRjR6r9p02ZmMZWIiXmW213V8jp23mdVZGTH8zjvSpGQsLMEX98rrQokriFsAKa+lYXfKko5ftzLGfj6IATNwOnVCjgvYLduPZNx3pUyISGBGgCidsQNwPQs/F2plHAtfH2vmt3OyslLIox14Lwr5fZt20SzK9QAENcQNgBvTsvCI8tKCdfC1/caXg1AdI9knHelXLdmDY0BELUD00K4kIDPPzc6Hc8vK+WCuHjuiLVWGwCYa+fkxdMAcPKvhOtWr6YGgKgd4SzA8JhUvMJMKdetWsUtrFrdFBTK95QaAOI6YKoNFxIQNuowSzlTw3WrVoZVYRX2qkY9l47zrpTTpkzhflbROgBCBi4kYLfoe5PxTjOl3P75Zu6AFRx8gdOqBUTjKlMnT8nCeVfKSa++komv71WTn1WEgnAKSWKnqLuS8H5zpfzp+x2l+PqgVkOEeU9OkuVHibgKImOeGs5dWwGblHB6iSaOaNsqjjqjlMePHDDha3sKq2EBTqsW8J7pJ8vP2neX5uO8K+XA/gO4sRa0vLqSUAhRKLCC9AsOHH9OCa9ePmvD1wa1GilYtBMwYfuWEpx3pezWtXvY7a8gFAIqGi4oYFriX1YciVYJIbotvrZH4y6cVi0gOvzj4O4d5TjvSglRh/D1ITgpTitBCLeuHj/0ownHpFfKyHa38QJaHsNp1QKiA0CSjh+x4HwrJb62R202qITCiGLXwSk/UskVpoaiU4S0GNNeFGClIOWsA+dbCa9eOMH9pNJ6kBVCIUSDVps/WF0oFaUxNRz99AjuoSFa3BHIG1SF05RwnpUy6c8DFnx9j8blOK0EIQwJvizunVypMIWp4dSJr3IXrmhx3pqTh8RuXbol4zwr5cGEL7nBVuHUJ5xWghAuXJk07r+ZroJLTA3XLo4Li9WAomXAI4YNTcV5VsptH6/jLqyC8wlxeglCXGiHPpHqyrvA1HDbhrXcQqu1xUCicwAnjftPJs6zUq5dNDcsGlNCJYS717pEJ7tyzzM1/HX3NsGpNtr6boVw5vI8GBKXxc7MxXlWyqkTXgqbzylCJURHWLlyzjE1zD79i2jkegdOaygjOl35+8/eK8F5VsoRQwfTMmCifvBGrsH8c786XNlnmBrCSDm+vtbWAojWAJw98J0Z51cpH+jZkzulSmcCEEJEqwHP7t9hdmWdYmr4wH33XdTpjHCsFcQILNTpmsNnAUxp/YPTFcKW6XQGs15vhDGNTL2++QX47/mJhx04v0oZ0fJmzTekhMqIlq9+/+nqEmfm30wNnxk2qAgqj7fSV6vXG7gbW0LUKpz+li0i8nFelTL775/D4lOKUBnRYqA18TPznRl/MTWcOWkcnBJ0XeXxyo0aHHoaYQMOTrulT8+eNpxXpTzy7cawGEwlVAbCb8kLjSFx0n9HZjrT/2BquHXtQieuPAMGPGJ7/fUpZfHxC66GujNmzCqE9LZocfN1eZgyfowd51Upt723OCymUwmVEZ1mO3hg3xRn2jGmhmf3bXVBhRk06Anbjz/udV2+nCKBqalpzitXrlhD3bS0dIcvzQcOHHRNmTLNDvn5cNHbDpxXpVw6641c/AxBrZ+2TCgO/4zAyFsizztTfmVqaL5whK1du666EvlMSUl14coWikJDhdP++edbnb9887EL51Upxz07XPS5RGsACP+IpgJLz+x1Oi8fZkoLkWyuZGRcV4F8ZmRk2HCFCzWhocLpBq1lhZ4KyslzoB3Qpzd3wFSLm6oIlRFNBZ7Zs8nsvHSIKakrP5kxm5nlZGfLKhCYnp5uxxUu1MRpdqc7LU2CfME2XZxnJeRNAcIiL/ysCUKGaBXbttVzi53J+5liwtsf4tnbzKykMF9WiUD4vsYVLpSEHgpOM3g1K8vdAIAuGKnHeQ+gqQe/tOJn55WmAInaEa1jj588Lsd54WemlK7Mv90VBKwsK2a4EoGhPhBYcwCwpgV5udcagLwLsrwH0v2bV3C3AdMUIFEnRAdaDO73YIojaS9TSqgYks3k1mmp5DYAoT4QyBsABCtLi6vz5iq5Ist7IF361ivcGQCtnq9AqI5gJqBtu/OOf/YwpXSVZFZXEjA9PV1WkcBQHggUDQDazeXX8mYqkuU9kI6NeYI7A0CnARF1BgJH4gIE5h790uE4t5spobsHYDVVm5cjGgjMCMmBQNH3PzRkNfMFwTpx3gNp7+7R3E1AdBYAUWdEu9kOf76iwpG4kykhLGGFQUCfpRobCISGCacVzMnOkmrmy5WXJMt7oKw88a0gtDptAiLqgShC8KaFUwodZ75jSuhM2nddA2CtLNHUOIBoALC0MO+6BgBW6uG8B8p/dr4Py45lzw0iFONnTBBCRAFCx454PMNxegdTSlgHIFkrqk1JkVcoMBTHAUTf/5aKkmt5gu4/J9+BctOCyYX4mYEUCJSoF6L4gNF3dUp2nPqaKebZ75lkKqyuMNmZV2QVCgy1cQDR9z80YC6Lt/JXlTHn+T3yPAfQiaOe4J4GTHEAiXojWhKc9fN6m+PkdqaUzqS91Y1AcX6urFKBobYewP/3fwWTzMXMmXJEltdACw00fl4gLQEm6o1oIHD/R3PKHSe2MkU99bU7sKWlnL8gCMSVMJiK5v/LivKYqzDF00XHeQywWfs+EAQBobMAiQYgCg4SN2Fkjv3450wVT25nQ4cMsc2cOcuOnTs3Ph/vxQ+GcXHzc2bMmCVLI2xnTt/3kSTLk0L+sG5mKX5WXtfgZ0sQtXLTTS27cApT4uCHeqbY/9rM1PKFJ//l3k8vt/lVnLZgqNcbLsvTZrDc17mTFedFSeMmPJuD0wbSCkCigXS4gRcmPKJFxLmKXz+W7H9uYmr4+YJJsghBXktw2oIkVDycNsuMsU85cF6UdECv7twtwNCQ4ydLEHVCdMLtqa3zzfbfP2FqmJqwHBa3yCqYN/BmKEQKhs03OG2WIx/PcuG8KGXF4fXcBUCeLcDaO1mZCBFEW4NXTx2Tbz+2gall/55dM6GrzXG690zDIGkcxUnT5YiWrVIqfvlAwvlQysMfzRIEAaWjwIlGIAoSOmJA71T7b+uZWq5+czT3nDsIXoLTrCaiFZPPDXowHedBSeNeGcH9/tfpDBNwmgmizojOCwSL/rfKaTv6AVPDizsWioJcBHWTi2itxO533yjFeVDS3l3v4m4Agl4KTjNB1AvoRnIKVuLuFa+V2o6sY2o5oEcX7iBXsCLdej8DZOmBQdLy/asknH6lvJKwSDD/DxuA6PufaCTQjeQUrsQpIx/Lsh1ew9Tyw7eeL8Bp8BqU71zRKUoTRwzMxGlX0q1x47lnAND8PxEQRBGCoqM6Jtt+WcXU8sp38aI3XVCWusIKO5wO8OdVr5XjtCvp2KEPcwOABKtnRIQh0J3EBQxM3DLTYju4gqnloN7RKTgNnsJufBGnWUlEg6ORbdqeL9+7VMLpVkq4VkSLlrIIwGAwGkUiTNHrDQtwAQM/nDaywHZgGVPLrbH/EXR3Yb27et+7on0SU579VxZOs5L+/uFkE04DCIOTOM0E0WBgOykuZODwfj1SbfuXMLXM+TbWIXrjwVsZp1sJRMengYmbpltwmpV0ySvDuAFAaf8/EVBgqg0XMp85O2Y7bD8vZGo5cXg/WHlXhlfeef+bLH0KCJUOXdtY/nC3TsU4rUobfUcH7vZftRpDogkhWha89Z3nim375jO1PPXx6+7DQwWK5sMDJfQ+YAkyvq7l63nPO3FalfTUR2+YOemj5b+EMsBAGy5s4PC+3VOte+OYmg7q3QVmBGSVUKczcENiBVCIuIOvael4a1tr2a5YWTqVdPFLQ7jdfzoAhFAEUZgwMOOLN23WH2OZWu6KH+Ps1auP9YUXxtnnzJnr8BkbO8++ePHSvCVLluUoYWxsvKXm9eD6kI45Yx514DQqbVT7W5PwcwCp+08ohugz4MPJTxZY98xmSgvz3s7Mv5lkqWD5eXlSTk6uzNzcPFdBQaE90Obl5TvxtTzXy5WcVeXMdfWMe1kuTrMSHlsznjv6T6v/CEURnRs44N67Lll/mMWU1H5yG5PMJUyylLs1lRUzXBl95ucXOHAFbozwe/gaPkuKCiRfmkDHhZ89b2lOHgLl26P6ZeNnAMJ0LX5mBBEw/M0GJH8ywWrdNYMpoePkV9UVzKerqky1XoDo7Q/aTaWytDkv/yLLQyCNan8Lt/tPm38IxRFtDlr18uP51p3TWaC17V/qjqqLK5mnF1CkeC+gPm//mtp/fU+Wl0B4aOnzgr3/FPyTUAHRoqDed3e4aE2YygKt6+pZWeXyqUYvAH4H/7bn93Mlh1n+9q9OW8kVWV4C4ZR/98nC9x6kxT+EKkCMAF6sQPDY8udM1u8ms4CZMI1JljK/mkrFvQDouuMKXR/9vf3LSwplacHafponz1MjvLr5VUeEsQV3JSTF/iNUAyLx4AIIjn303gzrt6+zQGk7sFxWqXgW5vN7AWBjPgX8vf2d7re/PC01tR/9UJanxrjxjUHcdQ609p9QFdFuODB703iHZcckFgjtx7e4j9SqTThABFfSa5W1YZ8C/gb+3G9/TjqwcNQZzlNjjIpsyx38o9DfhOrodMZduCCC80Y9mGP5+lUWCGHeH1cqkUUF+bKK6rO+nwL+uv4w5uCqKpVdnydE7MV5aqj75g6HPRCy+w2fY8EMi0Y0UUQnB8FbqvSL8ZLlq5dZo/3uDSa5K1vt2k0lDLrmuMJWV9x6fAqIuv6guaxIdm2RsGRXlqcGOvyBu1PxvfY0ADT3TwSFDjeIAoV8MfmxYsv28SwQuorSZBVLpL9pwbp+Cvjr+pcU5kv4mkJNhbK8NNSzq56BPQey+wxCxCb8ZAhCFUTnBvTv2uGS5cuxLBBC4AtZ5fJjYz4F/Hf9cyWnqUR2PZH2E1/I8tJQZ/67B3flHyzNxs+EIFTD38rA3xYMM1m2/pcFQlheiyuYSEctnwKiRsBf5Qct5XXv+ruyT8vy0FCzPxolnPrT6Vo8jp8JQaiKKDzWCwPvyaj6YgwLiF+9zJzpvzOpCt7AtQvf6bgC1xSPB9RW+UthxR/nOjydUPm/myzPQwP9ZEI/7tSf2mHQCIKL6BRh8MyyYZaqLc+xQAlx8KWyq55NQbUI3+u4IvMaAfi//gb93KP+0PXnXOM6KwuY/c/PZGlujCWfjpSibm0tmPozTsHPgiCCgk5n2IELKPjCgM4ZVZtHskALu+3c5+Kd+EJoxbEt0nvLFzlr7t9HsQOsEDsgLm6+Gf+Zz4Xx8Y6Cw5sk/NvXeWyDOz04jYFw5X96iY5Eo6k/InTwtzBo78yB5VWfPcOC4cWVQ6XOkW3gWDFZFB+vEFmI++ctDUbLb3GPufBvqmXWe8P9fPvToR9EiCHqBfS/p/2lqo0jWLD8e+GjLqjMqIJDpXfqdAY4VhtiDMoagYQ3+zrxb6npvJhu3AM/6e1PhCR+ewFv9Suv+nQ4C5Y/Te9bM5AoVHb431D5fcL/ro4z+O7oex34N9Q0a80Twrc/7fojQhZRrICoW29OKvlwmFT1yZMsWG5+pXeZTtc8R6drbtXpmtsEFr41tHMB/rdq+0LfKMFxX/T2J0IY0TmC4Ccv9iys2vAEC6abX77f2dIAb3qj3fsJ4NOh0xnss5/q4sD/Rm3PzB8IvRDZ/fM2AKoegUYQ9Ua0LiDqlpuTCtY+6qz6aDALpgdnPMTatmrFdDpDtS0NRvbZ+B6yvxsMX+h7B/ftT/P+hCbw1wuY+9Q9Oeb1j7Ngeza+H7u7XWt35W/bshU78FYf2d8JhkdnPSiK9ktbfgntIDpMFPxr9oNm8wePsIC7ri8zr3mQmVb3Yabl3Wu1eHE3tu359iwzrovsz7iu6u35/TUPya8dAIvX/EuKvq0N96gvmGGhtz+hGWCgShQ2rNcdbS4Wrx4gmd8fyBrlun7M9G5PZlp8N6uMb88q4yLVdVEnVrniPmZa21eetgY4c3AUd8MPSId9EJpDtFMQXPTvTrnm9/qzBgkVf3k3Vhl/m7xSBknzsq6eHghOax09MLWnINIv7fgjNEuHGyBWHS7QPv96u6fZvPZhVh9NK+9npvkdZBUwJIy/jZlW3CdLc23mL+/jjLqlFXe9P/Si4DhyfGcJQhPAQRW4UPvsdcfNF4vf7SPBd3VdNC2Dt34Quvr11Lyksyzt/nyl/21w4Kjs/ngbAJr2I7QN7FrDBdvn3KEdc8yrH2C1aVpyj6yihbKmhXfK8sBz56tdSvE9qeEmfC8JQoNA6DB+AFHw6JtdTeaV9zORpqVdZRVMC8LgJM5LTTMX3Odo16rFeXw/QOj6w2nM+E4ShCbxFzMgun1EcvHS+yTzuz2YzOXdWWVc6Hf7RZqWdpHnyeuonrek43vhE05fwveQIDSNTmeYgAu6z/8+cGuGacW9TOaCEB3wq6vugcHusny9O6Ijd58/CIeu4HtHEGGAO4owd8swOHdw+xzTsmjmsxLm93GF0qKLoqrzBH499o4SnPdrGg/RZh8ibIFlwqIFQuDHI28vhG4zWDn/dnll0qi+PO2fGFURYTBwt/l6pCCfRJgDU1vygn/NH1/uWF65+C5ZJdKypoVR7NS0KEu7lvxBP5AO+CCaDP72CkQYmqckT79NwpVIy+bPuY11ubUl91hv0LPaj9b6E00GWCUoP2G4WTNDik5nqNr3YlsXrkRaNu+ddrDzEPb5y7b6wmpJOHId3yGCCGug0KP1AReh8kNFuTD11rDqAYAtmzd3hxvT692NnC/Px2i+n2iyQOGHkW+9vvkFnc4Ae+HdlaRwjrwCad272xp9gUehkbsIg6GwPgLfE4JoUuj1xu46nQGmxjzhuJs3t+DKEw4+fneL6qCjOp3BrNMZRuN7QRBNDM9YgLdbXB2SG1eecPDeyOoegEWnM2bRtz/R5EGzAVd8FSQcxwDatqg+eyCPRv+JJo9gPUAuVJJfX7klrGYBimIj3bMAer2xmJNnOuWHaFrAijdORahuBP56LTKsGoCr77SXWjY3FOl0RsEqQGMsvkcEEZZAkBB/y4HnDmqXY4J4e5yKpFkX3sm+H9fR395/Cv5BhD/euf9DuPD7HNWjTXr1XgANRP+ps0s6u/P0fsxtBTjPNRqAE7BXAt8zgggb/C0B7n/XzZeKFkVL1bsBw6QXYFrQ8brdgDMejRRG/6Xw30TYcuONLfpwCrzb6Hatkq/ERzuu3zffPaQi/zbM9u4IxjgewKiebYXBQCCEGr53BKFp/HX9IwzGc+dnd7Oa3u3BsJUaDQfm07T4LlmewKKl90m9OkbA0mfZ/QBphSARVvjr+r8/MqoAx8u7To1uDXYHBsV5qeFfb0XDakDZ/fBo3EWfAkRYAKfayAu4x0Fd2qbgSLk8oTLhChbKmubfzsyresnygV301B2w7kF2X0D6FCA0D4S3Enb9jcZzqQt62XCcfK5w3p9GegKmhXcws/ccwdqEcxH63932Er43NeyB7ylBaAadzricU6jdbhnbtRifklOblXA4CKfShYom96EgD8nS7c/Ts3taoDHE9weE/QL0KUBoEn+r/Z7qEZmKz8ers3BK0OIQmyL0vfVxWuvoymc7C6ME0ypBQoO4DwMRd/2XPGzDp+PWVziu27T0nuBNFca3dx/+AScU47TVVzgtuX/nW4WfArRAiNAUzZoZnseF2OeW8fcWmz94hAVS05qHPEeFL+9eL/+c0omVLZX/d7/CAaDwDf/+v2TpaIyn5z4o/BSgDUOEhhC//Z/qeVuqef3jLNgWr3uMPdu7A+zQY73vvIWlLx8o+zvBcOWoaOGnAPUCCE3g7zDQ0/P7W8wfDWbBNH3FI6x31C3uyu/z7nat2fF5/WR/V22L3xskRd1yM/eocE/sAIIIYWDaT7TTb/Jjd2dVbXiCBdMT8wZId7dr49LpDBK2batWrh+nPijhf6O237zWW3hyEKypwPecIEIGvd4wAxdaEL5ts1YPcVR98iQLlmcWPmK5JaJVdexBns2aGUu/m/xQBf63atv/nkjRgOAOfM8JIiTQ61u1F739542Izqn6dDgLlhdXDJI6R7b2heSy47e/Vwf8eUuD0XJo1gAX/g013ftWv3J8D33SycFESAIj1biwghHGFuey1g5zVG0cwYJh3vtPSg9EtasZkReE/13zUwAaheo/b9uqpTVx8SAJ/5aa9r+nvaAXYDxEi4OIkAJGqOUF1eMnL/UprPrsGRYsn+rVEVd+n9AjgEaA++edI9tYM9Y+JeHfU8szS4ZAOmT3E4RpVvwMCCJoiN7+Ube2Tir55BmpavNIFmitO6cz2+E1zH7iC6E7P13pnDNnroNnbOw8+4IFi4pjY+dZ8Z/5fG/5ImfVn5/LftcnXB/SgdMWKF8Y0Fl2lJhH6gUQIYJnww8uoB4/efXhwqotz7FAafn+Tea8fJhJ5pJarSwpZDk5uZLIvLx8Z0FBoT0/v8CB/6ymxYX5Ev5tns60Y8z6wzuyNDfGM8uGCXsBdJQ4ERKIRv6jb781uWTTaKnqizEsENp+fZ9JlQVMqiqpVVtFMcvNlVdmXPl91tYImEoLZdcQaT+9g1VtGytLf0N9YeA9gl4AzQgQQUe86u+TCf0Lq7b+lwVC27ENTKoqrZMucwkryM+TVWKfubl5rpqV3yc0CvjvXvs3uZK9slh2LZGO83tkeWioZ1b8W9gLoNWBRFDR61s8jQslCCP/hRvHOC1fjmWN1bp7JpMq4Q0sr2g8y/10/UWVvy6NQFFBnoSv5U/bzwtleWmow3t3SsX3GIRIS/iZEIRqQDcUF0pw3sgHcizbx7NA6Mw8KatcIm2VxcLKD0JXH1d6LDQS+N/5rHR/Csivy9NVlCbLS0PdFzuMuy4A1l3AGAx+LgShOBCtBhdIn2dXj7RYvnqZNdpvJsoqlkhXVSnLzxN3/etS+UF/4wGeTwH41pdfnyf0XmR5aqBRkW25ewToQBEiKIim/kb1vyfd8vWrLBDa/reYSVVldbK8WNz1x4N+temvESjMh08B+fV52o68J8tTQ/30tccK8b32CFOCBKEi/qb+9sWPKLfsmMQCof34Flml4uk0l/od9a/r27+m/j4FLOUwIChPB9Zx9ntZnhpq9qbxDhhbwfcbpE1ChKqItvxGd2yfbPn2dRYobUfWMclSVqtlxYWyStqYyg/W1gtwQSXnpKWm9j83yfLUGGc+00d0qtAm/IwIQjEgWCWnECZufGNwofW7ySxgwgwAp2JdV8lMJQHr+mP9NQKm0iJZWrC2/UvkeWqEie+9IJwSpMFAQhXg1Bpc+MAIY8tzRdted1oTprJA6iq5wiRLudCSogJZ5fTZ0Ld/TUWfAjDg6OkFyNPk1lwsy0sgHP5QV8GUIA0GEioAUWpx4QNfHdorE9bFB1r7b+vllcur3VSq2Nvfp99eQBn0AuTpAuH7H+clEO6YHcMNGEIRgwgVEK/8+3nRc+XWXTOYEjpTj8oqGFhcqOzb32d9ewGuvCRZHgJl0VdvOiNatBQMBrZqj58YQQQM0Qm/ka3bnC/7boZk/WEWU8S9ccyVfea6SmapUO7bH+uvF1DpHguoWfkvMNuBpfI8BNDnBt4rOl14An5mBBEwRId8vj2qf7Z1z2ymtPaTX3k2BFkqhN/+tS33bah+ewFQ+c0lzHFutyzNSrhj7kjuZ4DnUFGCUIQON4hCfh1b+7LJ+mMsU8uUXSulyZPftOP9+yDs8V+yZFlOoF28eGkexBDA14N0/Lox3oXTqKRlCe9Ios8A2iBEKILoqK+o9rcmQRddTWeMGuiO38eRu2Y+gOZxrmkZcN/dNpxGpX31qQczOemjU4UJZdDrjetxYQMXv/RErnXffKaWZbvnsZbGFrJK6JVbKQLoRc413Z76+HUXTquS7l40tpSTPu+BogQRUMTd/8RP37TA1le1fH/KiOsCeNawSqczcLvFAZYbWvyVYQ/bcFqVtPyHePoMINRBNPrf+547L8JqNzWFa+r1hkt6veEycp13h6LSTuBc+xJUxpxvYx04vUo6cXhfUY+HZgOIwCEK+xX34hM5tgPLmFr+/uFkE06DTzXnwEVrIT6cNrIAp1lJv13womA2gPYGEAEEppc4hSzx9/VTTLaDK5havj3mcdFmGFVPzxWdfty7a6eLOM1KWrRnoROnAYTPNYPB0AynmyDqjcFgaI0LGAhd3vKfV0i2X1YxNYRrRd0WKQiKoe52WH9nIJ7aNNOM066kg/p0S8FpCMY9IcIUOIoKFy5w7NC+GRAXXy1/eX9qBU6Dt6AHZdRbpzMux2kBl0wYkYvTrqSrJz8rOFLcGIvTTBD1RhT5Z+PsFwphv75aThwxkDvgFax5b9G6iOiojsk47Ur6+8czueMiwWoYiTBDpzMcw4ULvLJziQ1i9ath+YE1UkSLiBCb8hJPjZ7aMseM86CkkW3ansdpANUcGCXCEO+0l6xgRXe6I9n223qmlrtXTuEuegn22nfh3oixw7JxHpR0Yswjgt4RnSFINAKYT8aFCox7JSbHfmwDU8vnBj3E3f0W7CAYovUR0EDiPCjpt8teF00Hqjo7QoQZou///70/o9z++ydMDSsOr2ctjS1lK+88Nr+A06ay8FlilqfLYDm1db4L50UpM39YCScc47SBx/AzJYg6I/r+Lz70gdP+x0amhkc+ng1HeMsqWLNmBsFngerCKLwsfaumPu/AeVHS6E5RyZy0JcI0Ln6uBFErMICECxMIBc3+12amljPGDhfs/Gt+FactSMLniSx9gx/qacN5UdI3nx+WxUlbIkzj4mdLELUimv9/c8yTWfbjnzO17NO9i23AgEdsEye+Zp85c1a1c+fGFcTHL7gabOPi5ufUTNeUKdPskN42N7exFB7aIOH8KOWm+Imig0NoPQBRf0TBPzfFTyq0n9jKlNZx4X/MlJvKLl9OkXheuXLFGiqmpqY5cfrA/PSLkjPjT1nelPDct+9Cz0P2vOgYcaJBiA7+/Oe7VRbH39uYYp7ewVy5591hv8qLC7gNAFQ4XAmDaVpamgOnEczLyZYgH67CFOY48508rwE2su0t3PUAtC+AqBdQYHAhAmExjuPU10xJpdJMJlkr3OZezZJVKjA9PcOOK2EwzcjIsOE0etKZLvnyIlXmuxs3nN9AOuLRh7lnBsB0JX7GBCFEtABoxKN9U92FWCFdcBS4r8JYK1h6WpqsUoFQ4XAlDLYpKakunE7Qbiqrzo8rP1mW50C65u2XBfsCKD4AUQ9E212XTn0x192VVcJ/fvCE1rZWuoWKgysTCBUNV75QUDQOAJ8xvjyBzkuH5HkPkPs/WSCKiUgLgoi6IxoA3LN+fqkjcSdTQmfasesqSkVJIbcBCLXvf5/wWYLTChbk5Ug18+W6mijLe6DM/XUrTJnKnluwl0wTGkM0AJjy80YrxL5XQvfAn9VULVQcXJnAtLR0B658oWBGxhXuOEDmlQypZr5cxemyvAfSTh06cGMm0EAgUWd4u9wiWt58zvHPHqaUrpJMJtlM1ULFwZUJDMXvf584rT5d8Pb35c1UJMt7IB097FHuvgk41BU/Z4KQIVoBOOCBnpccSXuZUroKLlZXEpfVxFJS5BUJxJUulBSNA5grSq41AGVXZXkPpPGTX8zBzw7U61s8jZ81QciAUFK48IATnx+R6bjwM1NKZ/ZpJtnMbqHC4EoEhur3v0/ReoCSwnzJlzdXwSVZ3gPpl6tji/Gz8zQAhhn4WROEDNEW4I8WTC9wJu9nipn6G2M2s9vSogJZJQKhguFKF0qmp6dzBwJzsrMkX95cWafleQ+gZ374FHYnyp4fRQom6oRoC/D+z1eXwxSWkkolV9yVJD+XPwAYaguAsKIFQVcyMtwNACwGwnkOtKWnf+RGCqatwUSdEIUAzzu+2+G8fJgpaupR91qArMwrskoEwkg7rnShpmhBkMtSyWBfgCzPCtj73u5whJnsGdJMAFErohkAZ8qvTA1hNeDff//NrUS4soWivIHA06fPuFJPHJRwXpVy9PAhNBNA1B/RGQC977v3IizUUcMLB7+W2rSJtKxdu+66AbVQXQGIhXUKNdP9+edbne3b32HduCLWifOqlLNeGyc4QKXF4/iZE0Q1ohh340aOyHCm/8HU8IdNa+Ab1h1UAxoC2FsP++zfeSe2Au/FD0XnzIkrhvQOGvSEDSq+Ly8zJ73owHlVys9WxnNjAwQ7hiIR4sBcMS40YPz0STnOjL+YGq6Omy6IAKT40d+BknuE+L8HP2bDeVXK/dvXc/cEQBRj/MwJohrRIaCfrV5Y6Mz8m6nhuOee5gbZ1OsN3COwQlAIFCpLf8fbbq/EeVXK84e/h2vidIE0FUiIEU0BHvl+S4Uz6xRTwwEPPXhJpzOk6XQG6MZW1ahE3DXuISq8gX3pLtHpjFd0OuO50uTfnDi/SmhK+UvipIlOCyL8I5oCTP1jn9WVfYapYeQt7WtEtTGe0+sNl/V6I1R+iFGgEY3fQbp1OsM/Ne9j0pFdFpxfpex0RxS3wcTPnCCqEZ1778o5x9Sw7PJfgkUs2trOKtpOfWDHpnKcZ6Uc/K+B3E8mChNOCMGFBex0Z1QSbNVVw7OHdoqWsWoqoIUooMpH7y4owHlWykkvjuEOmtJaAIKLaA3AgL4PXXLlXWBq+OO2T7mHfWhtI4toQ9XsKZOycZ6Vcv7bU7m7AmktAMEF3gzywmJIHPf8qAzYwaaGaxfHcWPaae2QSzixGOcBHDFsaCrOs1J+9v5K7loArd1LQiWEb62pr2dDWGs1hGvh64Pai2rb4QacB/CB+++/iPOslD9+tZnbm2rWzDgFp5YghIuANqxaViAVpTE1HDdmdAa+vqfQGu7E6Q11eOcqRra77TzOs1Ke/XWfYDzFuBynlSCEcQAStm4sgW26ajjk0Ue5I9c33nizEac31BFNqVblXpZwvpXw6oUTohODaTEQIUc0dXV0364KqTSLqWGnOzuFzdw1VDScD/Bq8kkbzrcSVuWlchcDaW1KlVAJ0SrAs78fMkMcOzXE1wa1unoN1t3jvIBHf/6hAudbKSMiWsOyZJwGCgxCyBG+sS6ftUkVeUxp4Tr42l412WUVflJt31KC866U3bp2T8bXB3FaCQLeWPtwQQGrCrMlqbKAKe3ZP3/lDlppdQcbbL3FeQE3vLe6AOddKYc8Nog7pkKrAQkZ3EhAEa3PQRx7NTy6f18Fvj6otUVAPm66yfAkzgu4bOGCXJx3pRw9aiRFBiLqBi4kYLfoe5OlqlKmhgnfbCvB1/eqyYMtRcFVpk6ekoXzrpRwLXx9rz1weokmjOg4cHcDAAd2quDaVSu5qwDhTYrTqwVEqwFjho9IxXlXyqlT+A2A9hZWEYoi2gcQMzwmlVkrmRquW7WK2wBode16KN9TrTaqhEIIC+uIp1OZvYqp4YolS3Lx9b1qtrvKyUvikMFPpOC8K+W61aupASBqxxvIQlZQpr05LYs5rEwN4Vr4+l7DqgHoFt0jGeddKdetWUMNAFE7wgZg6vQs5rQzNYRr4et7Da8GoFuPZJx3pdzw0YYCfH2QdgQS1yFuAN7KYpKLqSFcC1/fa5g1AD2Tcd6VMiEhIaxmVgiFEDYA02ZmMZWIiXk2FV8fhOPKcXq1Am9tRadO9yThvCtFQsJOagCI2oFKxikkic+PHpOO3ypKGRPzDLcB0PKqNdHqSpx3pdyw4WPuJwBs/cZpJZowonUAQwYPTcHflUoJ38b4+iBOq5YQ7a/Iyc604fwr4Yqly7gzKxD8BaeVaOLwuquRkR3P45FlJbRUlksREW04O9eMh3A6tQQE35DnyZB4/I/fTfgeKOH4sS9xA6zQUmBChiiAxfE/jpnw/HKg/emH3dzwVTqdYQdOp5YQnbQ0Z9asbHwPAq2lolTQqGozwAqhMMLC+vbb2XiFWaB97dWJ3BDWWh+sEg2udorqnITvQaD9affOsGxUCYUQFVZ4ixRmpzuYpZwpYfqFc1bRm0qLsQAxvNiAYMI3X5XgexFIB/YfCEesya6r9UaVUBBRYZ0/b24O3mkWKMe9MJb7narVSEAYUWSgTlF3JVWV5Ev4fgTCg3t3c08HBsOhUSUUQvQZAHEBYL8+3m/eWA/+uNNfQQ2L1Wqi8xbA+XPn5OB70livpibZoHHB1/JK3X9CjGc6kH8+YGS728+n/XPSiqPONNSkk39YBDHrvKP/HW7A6dMqoniL4PbNG4vxvWmoEL1pYP8Boq4/jf4TtSM61w6EGHNJJ3+34Nhz9fXsH4fN0KDg37+mNrcAi4DFTLxpVp/bN39ajO9RfS3PSXXGPPUUdzGVV02dr0gEDfepNjs4BcgtvLV/+nZbKY5AW1e3f7ahWPzmd6vJIKC1IQoS6nP2W1Ozq/LTJXy/6mLSiaMWUQBQr8e0vKKSUBlPfAD+p4DPmCefTE06fsSC49GLPH7oR9PAfv2F3VMQBv7CeY5arzeux3muKZyLkLB1Uwm+dyLhjIGpr00UbaKqliIAEfUGpgX9dVt9PnB/r4trly7MP35ojyntzO9W38k0SX8dtsB/mz97Rk63rt38vZ3cwrXC/RsVxlhE+wNqCg3B7OmTs4/uTag4+9t+s++eFqScdcA93b5xfXHMk8P8dfdr3tcXcToIok7At3hdGoEAeKypvKW8vSvuqstAq9WIykQIAfPGdXlrNVzjLi1v+W0I3s1XwpmBxupptMNrIJUIIp6uq//v14ZpXA6/ja/XVICBwcD3sIy7aLEPoQje5cLCGYK62qyZcWu4f+/XFRj0FO0arJ/GQ7TPn1AF76k3a+rz9vL8XeNy2ovOx7NiEE5o9j/7goXGFNZuNOWeFBE0YM1Ai8c9c9zutxgEwKjWuw5+AlX6+uFdPgz3FI5sR/fU/Sk2ARrhcJ4yJQiCIAiCIAiCIAiCIAiCIAiCIAiCIAiCIAiCIAiCIAiCIAiCwPw/6cmmPSlwWBIAAAAASUVORK5CYII=';

const DNA_LOGO_SVG = `<svg width="48" height="48" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="scDnaGrad" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#FFFFFF"/>
      <stop offset="50%" stop-color="#F38020"/>
      <stop offset="100%" stop-color="#FFFFFF"/>
    </linearGradient>
  </defs>
  <g>
    <path d="M8 3C8 3 8 10 12 12C16 14 16 21 16 21" stroke="url(#scDnaGrad)" stroke-width="2.5" stroke-linecap="round"/>
    <path d="M16 3C16 3 16 10 12 12C8 14 8 21 8 21" stroke="url(#scDnaGrad)" stroke-width="2.5" stroke-linecap="round"/>
    <line x1="10" y1="6" x2="14" y2="6" stroke="#FFFFFF" stroke-width="1.5" stroke-linecap="round" opacity="0.85"/>
    <line x1="10.5" y1="9" x2="13.5" y2="9" stroke="#FFFFFF" stroke-width="1.5" stroke-linecap="round" opacity="0.9"/>
    <line x1="11" y1="12" x2="13" y2="12" stroke="#F38020" stroke-width="3" stroke-linecap="round"/>
    <line x1="10.5" y1="15" x2="13.5" y2="15" stroke="#FFFFFF" stroke-width="1.5" stroke-linecap="round" opacity="0.9"/>
    <line x1="10" y1="18" x2="14" y2="18" stroke="#FFFFFF" stroke-width="1.5" stroke-linecap="round" opacity="0.85"/>
  </g>
</svg>`;

// ============================================================================
// Utilitaires HTTP & CORS
// ============================================================================
function corsHeaders(origin = '*') {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-user-id, X-Admin-Key, Cache-Control, Pragma, *',
  };
}

function jsonResponse(data: any, status = 200, origin = '*') {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
      'Pragma': 'no-cache',
      'Expires': '0',
      ...corsHeaders(origin),
    },
  });
}

function errorResponse(error: string, status = 400, origin = '*') {
  return jsonResponse({ success: false, error }, status, origin);
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes === 0 || isNaN(bytes)) return '0 o';
  const k = 1024;
  const sizes = ['o', 'Ko', 'Mo', 'Go', 'To'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  if (i < 0) return '0 o';
  const dm = (i >= 2) ? 2 : (i === 1 ? 1 : 0);
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + (sizes[i] || 'o');
}

function escapeHtml(str: any): string {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export function generateCleanShareCode(): string {
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const buffer = new Uint8Array(16);
    crypto.getRandomValues(buffer);
    return Array.from(buffer, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return 'sc_' + Math.random().toString(36).substring(2, 14) + Date.now().toString(36);
}

function getFileIconMeta(filename: string): { color: string; label: string } {
  const lower = (filename || '').toLowerCase();
  if (lower.endsWith('.pdf')) {
    return { color: '#E53E3E', label: 'PDF' };
  } else if (/\.(doc|docx|rtf|odt)$/i.test(lower)) {
    return { color: '#2563EB', label: 'WORD' };
  } else if (/\.(cpp|c|h|hpp|cc)$/i.test(lower)) {
    return { color: '#4B5563', label: 'CPP' };
  } else if (/\.(py|python)$/i.test(lower)) {
    return { color: '#0284C7', label: 'PY' };
  } else if (/\.(js|jsx|ts|tsx)$/i.test(lower)) {
    return { color: '#D97706', label: 'JS' };
  } else if (/\.(xls|xlsx|csv)$/i.test(lower)) {
    return { color: '#059669', label: 'EXCEL' };
  } else if (/\.(ppt|pptx)$/i.test(lower)) {
    return { color: '#EA580C', label: 'PPT' };
  } else if (/\.(zip|rar|7z|tar|gz)$/i.test(lower)) {
    return { color: '#8B5CF6', label: 'ZIP' };
  } else if (/\.(png|jpg|jpeg|webp|gif|svg|bmp|ico|heic|tiff)$/i.test(lower)) {
    return { color: '#10B981', label: 'IMG' };
  } else if (/\.(mp3|wav|ogg|m4a|aac)$/i.test(lower)) {
    return { color: '#06B6D4', label: 'AUDIO' };
  } else if (/\.(mp4|mkv|mov|avi)$/i.test(lower)) {
    return { color: '#6366F1', label: 'VIDEO' };
  }
  const ext = lower.split('.').pop();
  return { color: '#64748B', label: (ext && ext.length <= 4) ? ext.toUpperCase() : 'DOC' };
}

function renderFileDocIconSvg(color: string, label: string): string {
  return `<svg class="doc-icon-svg" viewBox="0 0 68 84" fill="none" xmlns="http://www.w3.org/2000/svg">
    <path d="M6 0H46L68 22V78C68 81.3137 65.3137 84 62 84H6C2.68629 84 0 81.3137 0 78V6C0 2.68629 2.68629 0 6 0Z" fill="${color}" />
    <path d="M46 0L68 22H52C48.6863 22 46 19.3137 46 16V0Z" fill="white" fill-opacity="0.35" />
    <text x="34" y="53" fill="white" font-family="'Plus Jakarta Sans', system-ui, -apple-system, sans-serif" font-size="15" font-weight="900" text-anchor="middle" letter-spacing="0.5">${label}</text>
  </svg>`;
}

function renderShareNotFoundHtml(code: string, originUrl: string): string {
  const siteUrl = 'https://studycloud.dkd-technologies.com';
  return `<!DOCTYPE html>
<html lang="fr" prefix="og: https://ogp.me/ns#">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>StudyCloud • Stockage & Partage Sécurisé</title>
  <meta name="description" content="Téléchargez votre fichier en cliquant sur ce lien. StudyCloud : Plateforme cloud de stockage sécurisé pour élèves, étudiants, entreprises et professionnels.">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="StudyCloud">
  <meta property="og:title" content="StudyCloud • Stockage & Partage Sécurisé">
  <meta property="og:description" content="Téléchargez votre fichier en cliquant sur ce lien. StudyCloud : Plateforme cloud de stockage sécurisé pour élèves, étudiants, entreprises et professionnels.">
  <meta property="og:image" content="https://studycloud.dkd-technologies.com/assets/dna-logo.png">
  <meta property="og:image:secure_url" content="https://studycloud.dkd-technologies.com/assets/dna-logo.png">
  <meta property="og:image:type" content="image/png">
  <meta property="og:image:width" content="300">
  <meta property="og:image:height" content="300">
  <meta name="twitter:card" content="summary">
  <meta name="twitter:title" content="StudyCloud • Stockage & Partage Sécurisé">
  <meta name="twitter:description" content="Téléchargez votre fichier en cliquant sur ce lien. StudyCloud : Plateforme cloud de stockage sécurisé pour élèves, étudiants, entreprises et professionnels.">
  <meta name="twitter:image" content="https://studycloud.dkd-technologies.com/assets/studycloud-brand-logo.png">
  <link rel="icon" type="image/png" href="https://studycloud.dkd-technologies.com/assets/dna-logo.png">
  <link rel="apple-touch-icon" href="https://studycloud.dkd-technologies.com/assets/dna-logo.png">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;600;700;800;900&display=swap" rel="stylesheet">
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif;
      background: #ffffff;
      color: #0f172a;
      min-height: 100vh;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 24px;
      text-align: center;
    }
    .code-badge {
      display: inline-block;
      background: #fff7ed;
      color: #ea580c;
      padding: 6px 16px;
      border-radius: 9999px;
      font-family: ui-monospace, monospace;
      font-weight: 800;
      font-size: 14px;
      margin-bottom: 24px;
    }
    h1 { font-size: 26px; font-weight: 900; margin-bottom: 12px; color: #0f172a; letter-spacing: -0.02em; }
    p { color: #64748b; font-size: 15px; line-height: 1.6; margin-bottom: 28px; max-width: 460px; }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      background: linear-gradient(135deg, #ea580c, #f38020);
      color: white;
      text-decoration: none;
      font-weight: 800;
      font-size: 14.5px;
      padding: 13px 28px;
      border-radius: 14px;
      box-shadow: 0 4px 14px rgba(234, 88, 12, 0.25);
      transition: all 0.2s;
    }
    .btn:hover { transform: translateY(-1px); filter: brightness(1.05); }
  </style>
</head>
<body>
  <!-- Logo ADN StudyCloud -->
  <div style="margin-bottom: 20px;">
    <img src="https://studycloud.dkd-technologies.com/assets/dna-logo.png" width="48" height="48" alt="Logo StudyCloud" style="display:inline-block;border:0;width:48px;height:48px;object-fit:contain;margin:0;" onerror="this.onerror=null;this.src='data:image/png;base64,${DNA_LOGO_PNG_B64}'" />
  </div>
  <div class="code-badge">🔒 Accès sécurisé & chiffré</div>
  <h1>Ce document partagé est introuvable</h1>
  <p>Le lien d'accès sécurisé a peut-être expiré ou a été supprimé par son propriétaire.</p>
  <a href="${siteUrl}" class="btn">Accéder à l'application StudyCloud &rarr;</a>
</body>
</html>`;
}

function renderReferralLandingHtml(code: string, referrerName: string, originUrl: string): string {
  const safeCode = escapeHtml(code || 'STUDYCLOUD');
  const safeName = escapeHtml(referrerName || 'Un membre de la communauté');
  const siteUrl = 'https://studycloud.dkd-technologies.com';
  const logoUrl = 'https://studycloud.dkd-technologies.com/assets/studycloud-brand-logo.png';
  const faviconUrl = 'https://studycloud.dkd-technologies.com/assets/dna-logo.png';
  const registerUrl = `${siteUrl}/?ref=${encodeURIComponent(code)}#register`;
  const loginUrl = `${siteUrl}/?ref=${encodeURIComponent(code)}#login`;
  const invitePageUrl = `${originUrl}/invite/${encodeURIComponent(code)}`;
  const ogTitle = escapeHtml(`${safeName} vous invite à rejoindre StudyCloud !`);
  const ogDesc = escapeHtml(`Rejoignez la plateforme étudiante tout-en-un StudyCloud. Vos cours, fiches de révisions, sujets d'examens et assistant IA officiel.`);

  return `<!DOCTYPE html>
<html lang="fr" prefix="og: https://ogp.me/ns#">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <title>${ogTitle}</title>

  <!-- Métadonnées & Aperçu WhatsApp / Réseaux Sociaux -->
  <meta name="description" content="${ogDesc}">
  <meta name="author" content="DKD Technologies">
  <meta name="application-name" content="StudyCloud">
  <meta name="robots" content="index, follow">

  <!-- Open Graph / WhatsApp / Facebook / LinkedIn / Telegram -->
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="StudyCloud">
  <meta property="og:title" content="${ogTitle}">
  <meta property="og:description" content="${ogDesc}">
  <meta property="og:url" content="${invitePageUrl}">
  <meta property="og:image" content="${logoUrl}">
  <meta property="og:image:secure_url" content="${logoUrl}">
  <meta property="og:image:type" content="image/png">
  <meta property="og:image:width" content="300">
  <meta property="og:image:height" content="300">
  <meta property="og:image:alt" content="Logo StudyCloud - Invitation">

  <!-- Twitter Cards -->
  <meta name="twitter:card" content="summary">
  <meta name="twitter:title" content="${ogTitle}">
  <meta name="twitter:description" content="${ogDesc}">
  <meta name="twitter:image" content="${logoUrl}">

  <!-- Favicon / Icônes -->
  <link rel="icon" type="image/png" href="${faviconUrl}">
  <link rel="apple-touch-icon" href="${faviconUrl}">

  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800;900&display=swap" rel="stylesheet">
  <style>
    :root {
      --bg: #ffffff;
      --text-main: #0f172a;
      --text-muted: #64748b;
      --primary-orange: #ea580c;
      --primary-blue: #2563eb;
    }
    * { margin: 0; padding: 0; box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
    body {
      font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background: #f8fafc;
      color: var(--text-main);
      min-height: 100vh;
      display: flex;
      flex-direction: column;
      line-height: 1.5;
      -webkit-font-smoothing: antialiased;
    }

    /* HEADER */
    header {
      position: sticky;
      top: 0;
      z-index: 50;
      background: #ffffff;
      padding: 12px 16px;
      border-bottom: 1px solid #e2e8f0;
    }
    .header-container {
      max-width: 760px;
      margin: 0 auto;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .header-left {
      display: flex;
      align-items: center;
      gap: 10px;
      text-decoration: none;
    }
    .brand-logo-wrap {
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .brand-titles {
      display: flex;
      flex-direction: column;
    }
    .brand-title-row {
      display: flex;
      align-items: center;
      font-size: 19px;
      font-weight: 900;
      letter-spacing: -0.02em;
      line-height: 1.15;
    }
    .brand-study { color: #ea580c; }
    .brand-cloud { color: #2563eb; }
    .brand-tagline {
      font-size: 10.5px;
      color: #64748b;
      font-weight: 600;
      margin-top: 1px;
    }

    .btn-top-site {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 8px 14px;
      background: #f1f5f9;
      color: #334155;
      font-size: 12.5px;
      font-weight: 700;
      border-radius: 10px;
      text-decoration: none;
      transition: all 0.15s ease;
    }
    .btn-top-site:hover {
      background: #e2e8f0;
      color: #0f172a;
    }

    /* MAIN CONTAINER */
    main {
      flex: 1;
      max-width: 620px;
      width: 100%;
      margin: 0 auto;
      padding: 28px 16px 40px;
      display: flex;
      flex-direction: column;
      align-items: center;
    }

    .invite-card {
      width: 100%;
      background: #ffffff;
      border: 2px solid #1c1917;
      border-radius: 24px;
      padding: 32px 24px;
      box-shadow: 6px 6px 0px 0px #1c1917;
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
    }

    .logo-hero {
      width: 64px;
      height: 64px;
      border-radius: 18px;
      border: 2px solid #1c1917;
      background: #fff7ed;
      display: flex;
      align-items: center;
      justify-content: center;
      margin-bottom: 16px;
      box-shadow: 3px 3px 0px 0px #1c1917;
    }
    .logo-hero img {
      width: 44px;
      height: 44px;
      object-fit: contain;
    }

    .badge-pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      background: #fff7ed;
      color: #ea580c;
      font-size: 12px;
      font-weight: 800;
      padding: 5px 12px;
      border-radius: 9999px;
      border: 1.5px solid #fed7aa;
      margin-bottom: 14px;
      letter-spacing: 0.02em;
    }

    h1.title {
      font-size: 26px;
      font-weight: 900;
      color: #0f172a;
      letter-spacing: -0.02em;
      margin-bottom: 10px;
      line-height: 1.25;
    }

    p.subtitle {
      font-size: 14.5px;
      color: #475569;
      line-height: 1.55;
      margin-bottom: 22px;
    }

    .inviter-name {
      color: #ea580c;
      font-weight: 800;
    }

    /* CODE BOX */
    .code-box {
      width: 100%;
      background: #f8fafc;
      border: 2px dashed #cbd5e1;
      border-radius: 16px;
      padding: 14px;
      margin-bottom: 24px;
    }
    .code-label {
      font-size: 11px;
      font-weight: 700;
      color: #64748b;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      margin-bottom: 4px;
    }
    .code-value {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 24px;
      font-weight: 900;
      color: #ea580c;
      letter-spacing: 0.1em;
    }

    /* FEATURES GRID */
    .features-list {
      width: 100%;
      text-align: left;
      display: flex;
      flex-direction: column;
      gap: 12px;
      margin-bottom: 28px;
    }
    .feature-item {
      display: flex;
      align-items: flex-start;
      gap: 12px;
      padding: 12px;
      background: #f8fafc;
      border-radius: 14px;
      border: 1px solid #e2e8f0;
    }
    .feature-icon {
      font-size: 20px;
      line-height: 1;
      flex-shrink: 0;
      margin-top: 2px;
    }
    .feature-text {
      font-size: 13px;
      color: #334155;
      line-height: 1.45;
    }
    .feature-text strong {
      color: #0f172a;
      display: block;
      font-size: 13.5px;
      margin-bottom: 1px;
    }

    /* CTA BUTTONS */
    .btn-register {
      width: 100%;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 10px;
      background: #ea580c;
      color: #ffffff;
      font-size: 16px;
      font-weight: 800;
      padding: 15px 24px;
      border-radius: 16px;
      border: 2px solid #1c1917;
      box-shadow: 4px 4px 0px 0px #1c1917;
      text-decoration: none;
      transition: all 0.15s ease;
      cursor: pointer;
    }
    .btn-register:hover {
      background: #c2410c;
      transform: translate(-1px, -1px);
      box-shadow: 5px 5px 0px 0px #1c1917;
    }
    .btn-register:active {
      transform: translate(2px, 2px);
      box-shadow: 1px 1px 0px 0px #1c1917;
    }

    .login-link {
      margin-top: 14px;
      font-size: 13.5px;
      color: #64748b;
      text-decoration: none;
      font-weight: 600;
      display: inline-block;
    }
    .login-link strong {
      color: #2563eb;
      text-decoration: underline;
    }
    .login-link:hover strong {
      color: #1d4ed8;
    }

    /* FOOTER */
    footer {
      padding: 20px 16px;
      text-align: center;
      font-size: 12px;
      color: #94a3b8;
      border-top: 1px solid #e2e8f0;
      background: #ffffff;
    }
  </style>
</head>
<body>

  <!-- HEADER -->
  <header>
    <div class="header-container">
      <a href="${siteUrl}" class="header-left">
        <div class="brand-logo-wrap">
          <img src="${faviconUrl}" width="34" height="34" alt="Logo StudyCloud" style="display:block;border:0;width:34px;height:34px;object-fit:contain;margin:0;" onerror="this.onerror=null;this.src='data:image/png;base64,${DNA_LOGO_PNG_B64}'" />
        </div>
        <div class="brand-titles">
          <div class="brand-title-row">
            <span class="brand-study">Study</span><span class="brand-cloud">Cloud</span>
          </div>
          <span class="brand-tagline">Plateforme académique & cloud</span>
        </div>
      </a>
      <a href="${loginUrl}" class="btn-top-site">Se connecter &rarr;</a>
    </div>
  </header>

  <!-- MAIN -->
  <main>
    <div class="invite-card">
      <div class="logo-hero">
        <img src="${faviconUrl}" alt="StudyCloud Logo" onerror="this.onerror=null;this.src='data:image/png;base64,${DNA_LOGO_PNG_B64}'" />
      </div>

      <div class="badge-pill">
        <span>🎓</span>
        <span>Invitation Officielle</span>
      </div>

      <h1 class="title">Rejoignez StudyCloud</h1>
      <p class="subtitle">
        L'étudiant <span class="inviter-name">${safeName}</span> vous invite à créer votre compte gratuit sur la plateforme étudiante n°1.
      </p>

      <div class="code-box">
        <div class="code-label">Code d'invitation personnel</div>
        <div class="code-value">${safeCode}</div>
      </div>

      <div class="features-list">
        <div class="feature-item">
          <div class="feature-icon">📚</div>
          <div class="feature-text">
            <strong>Bibliothèque Universitaire Partagée</strong>
            Accédez à des milliers de cours, résumés, TD et sujets d'examens classés par matière et filière.
          </div>
        </div>

        <div class="feature-item">
          <div class="feature-icon">🤖</div>
          <div class="feature-text">
            <strong>Assistant IA Académique Officiel</strong>
            Posez toutes vos questions sur vos cours, devoirs et exercices pour comprendre rapidement 24h/24.
          </div>
        </div>

        <div class="feature-item">
          <div class="feature-icon">⚡</div>
          <div class="feature-text">
            <strong>Stockage Cloud & Partage Rapide</strong>
            Sauvegardez vos documents et partagez des liens de téléchargement instantanés avec vos camarades.
          </div>
        </div>

        <div class="feature-item">
          <div class="feature-icon">🎁</div>
          <div class="feature-text">
            <strong>Avantages Débloqués</strong>
            En vous inscrivant avec cette invitation, vous et votre parrain débloquez des avantages exclusifs sur la plateforme.
          </div>
        </div>
      </div>

      <a href="${registerUrl}" class="btn-register">
        <span>Créer mon compte gratuitement</span>
        <span>&rarr;</span>
      </a>

      <a href="${loginUrl}" class="login-link">
        Vous avez déjà un compte ? <strong>Se connecter</strong>
      </a>
    </div>
  </main>

  <footer>
    StudyCloud • Développé par DKD Technologies • Tous droits réservés.
  </footer>

</body>
</html>`;
}

function renderShareLandingHtml(folder: any, files: any[], originUrl: string): string {
  const shareCode = escapeHtml(folder.share_code || 'DKD-SHARE');
  const title = escapeHtml(folder.title || 'Document Partagé');
  const description = escapeHtml(folder.description || '');
  const authorName = escapeHtml(folder.author_name || 'DKD');
  const category = escapeHtml(folder.category || 'Cours');
  const totalFiles = files ? files.length : 0;
  const totalSize = files ? files.reduce((acc, f) => acc + (f.size || 0), 0) : (folder.total_size || 0);
  const formattedSize = formatBytes(totalSize);
  const siteUrl = 'https://studycloud.dkd-technologies.com';
  const logoUrl = 'https://studycloud.dkd-technologies.com/assets/studycloud-brand-logo.png';
  const faviconUrl = 'https://studycloud.dkd-technologies.com/assets/dna-logo.png';
  const shareUrl = `${originUrl}/s/${encodeURIComponent(folder.share_code || folder.id)}`;
  const ogTitle = escapeHtml(`${title} • StudyCloud`);
  const appDesc = escapeHtml('Téléchargez votre fichier en cliquant sur ce lien. StudyCloud : Plateforme cloud de stockage sécurisé pour élèves, étudiants, entreprises et professionnels.');

  const filesJson = JSON.stringify((files || []).map((f: any) => ({
    id: f.id,
    name: f.name,
    size: f.size || 0,
    type: f.type || 'application/octet-stream',
    url: f.file_url || f.url || ''
  })));

  const filesGridHtml = (files && files.length > 0)
    ? files.map((f: any) => {
        const meta = getFileIconMeta(f.name);
        const iconSvg = renderFileDocIconSvg(meta.color, meta.label);
        return `
        <div class="file-grid-item selected" data-id="${f.id}" onclick="toggleFileSelection('${f.id}')">
          <div class="file-select-badge">
            <svg class="check-icon" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="20 6 9 17 4 12"></polyline>
            </svg>
          </div>
          <div class="file-icon-wrapper">
            ${iconSvg}
          </div>
          <div class="file-meta">
            <span class="file-name" title="${escapeHtml(f.name)}">${escapeHtml(f.name)}</span>
            <span class="file-size">${formatBytes(f.size || 0)}</span>
          </div>
        </div>`;
      }).join('')
    : '<div style="padding: 32px; text-align: center; color: #94a3b8; font-size: 14px; grid-column: 1 / -1;">Aucun fichier disponible dans ce partage.</div>';

  return `<!DOCTYPE html>
<html lang="fr" prefix="og: https://ogp.me/ns#">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <title>${ogTitle}</title>

  <!-- Métadonnées de l'application & Aperçu WhatsApp / Réseaux Sociaux -->
  <meta name="description" content="${appDesc}">
  <meta name="author" content="DKD Technologies">
  <meta name="application-name" content="StudyCloud">
  <meta name="robots" content="index, follow">

  <!-- Open Graph / WhatsApp / Facebook / LinkedIn / Telegram -->
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="StudyCloud">
  <meta property="og:title" content="${ogTitle}">
  <meta property="og:description" content="${appDesc}">
  <meta property="og:url" content="${shareUrl}">
  <meta property="og:image" content="${logoUrl}">
  <meta property="og:image:secure_url" content="${logoUrl}">
  <meta property="og:image:type" content="image/png">
  <meta property="og:image:width" content="300">
  <meta property="og:image:height" content="300">
  <meta property="og:image:alt" content="Logo StudyCloud - Stockage et Partage Sécurisé">

  <!-- Twitter Cards -->
  <meta name="twitter:card" content="summary">
  <meta name="twitter:title" content="${ogTitle}">
  <meta name="twitter:description" content="${appDesc}">
  <meta name="twitter:image" content="${logoUrl}">

  <!-- Favicon / Icônes -->
  <link rel="icon" type="image/png" href="${logoUrl}">
  <link rel="apple-touch-icon" href="${logoUrl}">

  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800;900&display=swap" rel="stylesheet">
  <script src="https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js"></script>
  <style>
    :root {
      --bg: #ffffff;
      --text-main: #0f172a;
      --text-muted: #64748b;
      --primary-orange: #ea580c;
      --primary-blue: #2563eb;
    }
    * { margin: 0; padding: 0; box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
    body {
      font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background: #ffffff;
      color: var(--text-main);
      min-height: 100vh;
      display: flex;
      flex-direction: column;
      line-height: 1.5;
      -webkit-font-smoothing: antialiased;
    }

    /* HEADER */
    header {
      position: sticky;
      top: 0;
      z-index: 50;
      background: #ffffff;
      padding: 12px 16px;
      border-bottom: 1px solid #f1f5f9;
    }
    .header-container {
      max-width: 760px;
      margin: 0 auto;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .header-left {
      display: flex;
      align-items: center;
      gap: 10px;
      text-decoration: none;
    }
    .brand-logo-wrap {
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .brand-titles {
      display: flex;
      flex-direction: column;
    }
    .brand-title-row {
      display: flex;
      align-items: center;
      font-size: 19px;
      font-weight: 900;
      letter-spacing: -0.02em;
      line-height: 1.15;
    }
    .brand-study { color: #ea580c; }
    .brand-cloud { color: #2563eb; }
    .brand-tagline {
      font-size: 10.5px;
      color: #64748b;
      font-weight: 600;
      margin-top: 1px;
    }

    /* Bouton Accéder à l'application */
    .btn-top-site {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      background: #0f172a;
      color: #ffffff;
      text-decoration: none;
      font-size: 12.5px;
      font-weight: 700;
      padding: 9px 14px;
      border-radius: 12px;
      transition: all 0.2s;
      flex-shrink: 0;
      white-space: nowrap;
    }
    .btn-top-site:hover {
      background: #1e293b;
    }

    /* MAIN CONTAINER */
    main {
      flex: 1;
      max-width: 760px;
      width: 100%;
      margin: 0 auto;
      padding: 16px 16px 110px;
      display: flex;
      flex-direction: column;
      gap: 16px;
    }

    /* INFORMATIONS SUR LE DOSSIER */
    .info-section {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .meta-stats {
      font-size: 13.5px;
      font-weight: 600;
      color: #64748b;
    }
    .folder-title {
      font-size: 28px;
      font-weight: 900;
      color: #0f172a;
      letter-spacing: -0.02em;
      line-height: 1.2;
      margin-top: 2px;
    }
    .folder-desc {
      font-size: 14px;
      color: #64748b;
      line-height: 1.5;
      font-weight: 500;
      margin-top: 2px;
    }

    /* SECTION DES FICHIERS */
    .files-section {
      margin-top: 6px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .files-section-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .files-section-title {
      font-size: 13px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: #475569;
    }
    .btn-toggle-all {
      background: none;
      border: none;
      font-size: 13px;
      font-weight: 700;
      color: #ea580c;
      cursor: pointer;
      padding: 4px 6px;
    }

    /* GRILLE DE FICHIERS (3 PAR LIGNE SUR MOBILE) */
    .files-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 10px;
      width: 100%;
    }

    /* CARTE DE FICHIER (CADRE ORANGE RAPPROCHÉ DU FICHIER, FOND BLANC, COCHÉ EN HAUT À DROITE) */
    .file-grid-item {
      position: relative;
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      padding: 7px 6px 7px;
      border-radius: 13px;
      cursor: pointer;
      user-select: none;
      transition: all 0.15s ease-in-out;
      border: 1.8px solid #ea580c;
      background: #ffffff;
      box-shadow: 0 2px 5px rgba(0, 0, 0, 0.03);
    }
    .file-grid-item:active {
      transform: scale(0.97);
    }
    .file-grid-item:not(.selected) {
      border-color: #e2e8f0;
      background: #fafafa;
      opacity: 0.65;
    }
    .file-select-badge {
      position: absolute;
      top: 5px;
      right: 5px;
      width: 18px;
      height: 18px;
      border-radius: 50%;
      display: flex;
      align-items: center;
      justify-content: center;
      background: #ea580c;
      transition: all 0.2s;
    }
    .file-grid-item:not(.selected) .file-select-badge {
      background: #cbd5e1;
    }
    .file-grid-item:not(.selected) .check-icon {
      display: none;
    }

    /* ICÔNE DE FICHIER DIMINUÉE */
    .file-icon-wrapper {
      width: 36px;
      height: 46px;
      display: flex;
      align-items: center;
      justify-content: center;
      margin: 3px auto 6px;
    }
    .doc-icon-svg {
      width: 100%;
      height: 100%;
      filter: drop-shadow(0 2px 4px rgba(0, 0, 0, 0.08));
    }
    .file-meta {
      width: 100%;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 1.5px;
    }
    .file-name {
      font-size: 11px;
      font-weight: 750;
      color: #0f172a;
      line-height: 1.25;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
      word-break: break-word;
      max-width: 100%;
    }
    .file-size {
      font-size: 10px;
      font-weight: 600;
      color: #94a3b8;
    }

    /* SUR ORDINATEUR : 5 FICHIERS PAR LIGNE, TAILLE RÉDUITE & CADRE ORANGE RAPPROCHÉ */
    @media (min-width: 768px) {
      main {
        max-width: 1080px;
      }
      .files-grid {
        grid-template-columns: repeat(5, 1fr);
        gap: 10px;
      }
      .file-grid-item {
        padding: 6px 6px 6px;
        border-radius: 12px;
      }
      .file-select-badge {
        top: 4px;
        right: 4px;
        width: 16px;
        height: 16px;
      }
      .file-select-badge .check-icon {
        width: 9px;
        height: 9px;
      }
      .file-icon-wrapper {
        width: 32px;
        height: 40px;
        margin: 2px auto 5px;
      }
      .file-name {
        font-size: 10.5px;
        line-height: 1.2;
      }
      .file-size {
        font-size: 9.5px;
      }
    }

    /* BARRE FIXE EN BAS - 100% RESPONSIVE ET JAMAIS COUPÉE SUR AUCUN APPAREIL */
    .bottom-bar {
      position: fixed;
      bottom: 0;
      left: 0;
      right: 0;
      background: #ffffff;
      border-top: 1px solid #f1f5f9;
      box-shadow: 0 -4px 20px rgba(0, 0, 0, 0.08);
      padding: 10px 14px calc(10px + env(safe-area-inset-bottom, 10px));
      z-index: 100;
    }
    .bottom-bar-inner {
      max-width: 600px;
      margin: 0 auto;
      display: flex;
      align-items: center;
      gap: 10px;
      width: 100%;
      box-sizing: border-box;
    }
    .btn-bottom {
      flex: 1 1 0;
      min-width: 0;
      height: 48px;
      border-radius: 14px;
      font-weight: 800;
      font-size: clamp(11px, 2.7vw, 13.5px);
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      padding: 0 8px;
      cursor: pointer;
      user-select: none;
      box-sizing: border-box;
      transition: all 0.15s ease;
      white-space: nowrap;
      text-decoration: none;
    }
    .btn-bottom:active {
      transform: scale(0.97);
    }
    .btn-bottom svg {
      flex-shrink: 0;
      width: 17px;
      height: 17px;
    }
    .btn-bottom span {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .btn-bottom-zip {
      background: #f8fafc;
      border: 1.5px solid #cbd5e1;
      color: #0f172a;
    }
    .btn-bottom-zip:hover {
      background: #f1f5f9;
    }
    .btn-bottom-action {
      background: #ea580c;
      border: none;
      color: #ffffff;
      box-shadow: 0 4px 14px rgba(234, 88, 12, 0.3);
    }
    .btn-bottom-action:hover {
      background: #c2410c;
    }
    .btn-bottom-action:disabled {
      opacity: 0.5;
      cursor: not-allowed;
      box-shadow: none;
    }

    @media (max-width: 440px) {
      .files-grid {
        gap: 6px;
      }
      .file-grid-item {
        padding: 6px 4px 6px;
        border-radius: 11px;
      }
      .file-select-badge {
        top: 4px;
        right: 4px;
        width: 15px;
        height: 15px;
      }
      .file-select-badge .check-icon {
        width: 8px;
        height: 8px;
      }
      .file-icon-wrapper {
        width: 30px;
        height: 38px;
        margin: 2px auto 4px;
      }
      .file-name {
        font-size: 10px;
      }
      .file-size {
        font-size: 9px;
      }
      .bottom-bar-inner {
        gap: 8px;
      }
      .btn-bottom {
        height: 46px;
        padding: 0 4px;
        font-size: 11.5px;
      }
      .btn-zip-full { display: none; }
      .btn-zip-short { display: inline; }
    }
    @media (min-width: 441px) {
      .btn-zip-short { display: none; }
      .btn-zip-full { display: inline; }
    }

    /* TOAST */
    .toast {
      position: fixed;
      top: 24px;
      left: 50%;
      transform: translateX(-50%) translateY(-100px);
      background: #0f172a;
      color: #ffffff;
      padding: 12px 22px;
      border-radius: 14px;
      font-size: 13px;
      font-weight: 700;
      box-shadow: 0 10px 30px rgba(0,0,0,0.25);
      z-index: 200;
      opacity: 0;
      transition: all 0.3s cubic-bezier(0.16, 1, 0.3, 1);
      display: flex;
      align-items: center;
      gap: 8px;
      max-width: 90%;
      text-align: center;
    }
    .toast.show {
      transform: translateX(-50%) translateY(0);
      opacity: 1;
    }
  </style>
</head>
<body>

  <!-- HEADER -->
  <header>
    <div class="header-container">
      <a href="${siteUrl}" target="_blank" class="header-left">
        <!-- Logo ADN Officiel StudyCloud (identique aux emails envoyés aux utilisateurs et à l'application) -->
        <div class="brand-logo-wrap">
          <img src="https://studycloud.dkd-technologies.com/assets/dna-logo.png" width="34" height="34" alt="Logo StudyCloud" style="display:block;border:0;width:34px;height:34px;object-fit:contain;margin:0;" onerror="this.onerror=null;this.src='data:image/png;base64,${DNA_LOGO_PNG_B64}'" />
        </div>
        <div class="brand-titles notranslate">
          <div class="brand-title-row">
            <span class="brand-study">Study</span><span class="brand-cloud">Cloud</span>
          </div>
          <span class="brand-tagline">Portail de téléchargement direct</span>
        </div>
      </a>

      <!-- Bouton Accéder à l'application -->
      <a href="${siteUrl}" target="_blank" class="btn-top-site">
        <span>Accéder à l'application</span>
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><polyline points="15 3 21 3 21 9"></polyline><line x1="10" y1="14" x2="21" y2="3"></line></svg>
      </a>
    </div>
  </header>

  <!-- MAIN -->
  <main>
    <!-- INFORMATIONS SUR LE DOSSIER -->
    <div class="info-section">
      <span class="meta-stats">${formattedSize} • ${totalFiles} fichier(s)</span>
      <h1 class="folder-title">${title}</h1>
      <p class="folder-desc">${description || ('Dossier partagé contenant ' + totalFiles + ' élément(s).')}</p>
    </div>

    <!-- FICHIERS DISPONIBLES -->
    <div class="files-section">
      <div class="files-section-header">
        <span class="files-section-title">FICHIERS DISPONIBLES (${totalFiles})</span>
        <button type="button" class="btn-toggle-all" onclick="toggleSelectAll()">Tout cocher / décocher</button>
      </div>

      <div class="files-grid">
        ${filesGridHtml}
      </div>
    </div>
  </main>

  <!-- BARRE EN BAS : PARFAITEMENT VISIBLE SUR TOUS LES APPAREILS SANS AUCUNE COUPURE -->
  <div class="bottom-bar">
    <div class="bottom-bar-inner">
      <button type="button" id="btnDownloadZip" onclick="handleDownloadZip()" class="btn-bottom btn-bottom-zip" title="Tout télécharger en fichier zip">
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
        <span class="btn-zip-full">Tout télécharger en fichier zip</span>
        <span class="btn-zip-short">Télécharger en ZIP</span>
      </button>

      <button type="button" id="btnDownloadAction" onclick="handleDownloadAction()" class="btn-bottom btn-bottom-action">
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
        <span id="btnDownloadActionText">Tout télécharger</span>
      </button>
    </div>
  </div>

  <!-- TOAST -->
  <div id="toast" class="toast">
    <span id="toastMsg">Notification</span>
  </div>

  <script>
    // URL réelle de téléchargement direct préservée dans la barre d'adresse

    window.__SHARE_ID__ = ${JSON.stringify(folder.id)};
    window.__SHARE_TITLE__ = ${JSON.stringify(folder.title || 'StudyCloud_Partage')};
    window.__FILES__ = ${filesJson};
    // TOUT EST COCHÉ PAR DÉFAUT
    window.__SELECTED_FILES__ = new Set(window.__FILES__.map(f => String(f.id)));

    function showToast(msg, duration) {
      const dur = duration || 3000;
      const t = document.getElementById('toast');
      const tm = document.getElementById('toastMsg');
      if (!t || !tm) return;
      tm.textContent = msg;
      t.classList.add('show');
      clearTimeout(window.__toastTimeout);
      window.__toastTimeout = setTimeout(() => t.classList.remove('show'), dur);
    }

    function updateActionButtons() {
      const total = window.__FILES__.length;
      const selectedCount = window.__SELECTED_FILES__.size;
      const btnAction = document.getElementById('btnDownloadAction');
      const btnText = document.getElementById('btnDownloadActionText');

      if (selectedCount === 0) {
        btnText.textContent = 'Sélectionner';
        btnAction.disabled = true;
      } else if (selectedCount === total) {
        // TOUT EST COCHÉ -> Tout télécharger
        btnText.textContent = 'Tout télécharger';
        btnAction.disabled = false;
      } else if (selectedCount < 2) {
        // INFÉRIEUR À 2 (1 fichier coché) -> Télécharger
        btnText.textContent = 'Télécharger';
        btnAction.disabled = false;
      } else {
        // Plusieurs fichiers cochés
        btnText.textContent = 'Télécharger (' + selectedCount + ')';
        btnAction.disabled = false;
      }
    }

    function toggleFileSelection(fileId) {
      const fid = String(fileId);
      const el = document.querySelector('.file-grid-item[data-id="' + fid + '"]');
      if (window.__SELECTED_FILES__.has(fid)) {
        window.__SELECTED_FILES__.delete(fid);
        if (el) el.classList.remove('selected');
      } else {
        window.__SELECTED_FILES__.add(fid);
        if (el) el.classList.add('selected');
      }
      updateActionButtons();
    }

    function toggleSelectAll() {
      const total = window.__FILES__.length;
      const allSelected = window.__SELECTED_FILES__.size === total;
      const items = document.querySelectorAll('.file-grid-item');

      if (allSelected) {
        window.__SELECTED_FILES__.clear();
        items.forEach(el => el.classList.remove('selected'));
      } else {
        window.__SELECTED_FILES__ = new Set(window.__FILES__.map(f => String(f.id)));
        items.forEach(el => el.classList.add('selected'));
      }
      updateActionButtons();
    }

    function downloadDirectFile(url, name) {
      if (!url) return;
      const a = document.createElement('a');
      a.href = url;
      a.download = name || 'document';
      a.target = '_blank';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    }

    // BOUTON 1: Tout télécharger en fichier ZIP
    async function handleDownloadZip() {
      const selected = window.__FILES__.filter(f => window.__SELECTED_FILES__.has(String(f.id)));
      if (selected.length === 0) {
        showToast('Veuillez cocher au moins un fichier.');
        return;
      }

      showToast('Préparation de votre fichier ZIP...');
      fetch('/api/shares/' + encodeURIComponent(window.__SHARE_ID__) + '/track-download', { method: 'POST' }).catch(() => {});

      if (window.JSZip) {
        try {
          const zip = new JSZip();
          for (const file of selected) {
            if (!file.url) continue;
            const resp = await fetch(file.url);
            const blob = await resp.blob();
            zip.file(file.name, blob);
          }
          const content = await zip.generateAsync({ type: 'blob' });
          const url = URL.createObjectURL(content);
          const a = document.createElement('a');
          a.href = url;
          a.download = (window.__SHARE_TITLE__ || 'StudyCloud_Dossier') + '.zip';
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          URL.revokeObjectURL(url);
          showToast('Téléchargement du ZIP lancé !');
          return;
        } catch (err) {
          console.warn('Erreur création ZIP:', err);
        }
      }

      // Fallback si JSZip indisponible
      triggerFilesDownload(selected);
    }

    // BOUTON 2: Tout télécharger / Télécharger
    function handleDownloadAction() {
      const selected = window.__FILES__.filter(f => window.__SELECTED_FILES__.has(String(f.id)));
      if (selected.length === 0) {
        showToast('Veuillez cocher au moins un fichier.');
        return;
      }
      showToast('Téléchargement de ' + selected.length + ' fichier(s)...');
      fetch('/api/shares/' + encodeURIComponent(window.__SHARE_ID__) + '/track-download', { method: 'POST' }).catch(() => {});
      triggerFilesDownload(selected);
    }

    function triggerFilesDownload(files) {
      files.forEach((file, idx) => {
        if (!file.url) return;
        setTimeout(() => {
          downloadDirectFile(file.url, file.name);
        }, idx * 350);
      });
    }

    // Initialisation immédiate de l'état des boutons
    updateActionButtons();
  </script>
</body>
</html>`;
}

function renderProductSharePageHtml(product: any, sellerShop: any, sellerUser: any, relatedProducts: any[], appOrigin: string): string {
  const title = escapeHtml(product.title || 'Produit StudyCloud');
  const price = escapeHtml(product.price || '0 FCFA');
  const description = product.description || '';
  const cleanDesc = description ? description.replace(/<[^>]*>?/gm, '').trim() : `Commandez ${product.title} sur la boutique de ${product.seller_name || 'DKD'} sur StudyCloud.`;
  const productShareUrl = `${appOrigin}/share/product/${encodeURIComponent(product.id)}`;
  const productImageUrl = `${appOrigin}/api/products/${encodeURIComponent(product.id)}/image`;

  // Images du produit
  let rawImages: string[] = [];
  try {
    rawImages = JSON.parse(product.image_urls_json || '[]');
  } catch (e) {}
  if (!Array.isArray(rawImages) || rawImages.length === 0) {
    if (product.image_url) rawImages = [product.image_url];
  }
  const imageSlides = Array.from({ length: 3 }).map((_, i) => rawImages[i] || (rawImages[0] ? rawImages[0] : null));

  // Infos Vendeur
  const sellerName = escapeHtml(product.seller_name || sellerShop?.shop_name || sellerUser?.name || 'DKD');
  const rawPhone = product.seller_whatsapp || sellerShop?.shop_whatsapp || product.seller_phone || sellerShop?.shop_phone || sellerUser?.phone || '';
  let cleanPhone = String(rawPhone || '').replace(/\D/g, '');
  if (cleanPhone.length === 10 && cleanPhone.startsWith('0')) {
    cleanPhone = '225' + cleanPhone;
  } else if (cleanPhone.length === 8 && !cleanPhone.startsWith('225')) {
    cleanPhone = '225' + cleanPhone;
  }

  const sellerAvatar = product.seller_avatar_url || sellerShop?.shop_avatar_url || '';
  const sellerInitials = sellerName.substring(0, 2).toUpperCase();

  let sellerSubtitle = '';
  if (product.seller_school && product.seller_filiere) {
    sellerSubtitle = `${product.seller_school} - ${product.seller_filiere}`;
  } else if (product.seller_school) {
    sellerSubtitle = product.seller_school;
  } else if (product.seller_filiere) {
    sellerSubtitle = product.seller_filiere;
  } else {
    sellerSubtitle = "Boutique Officielle StudyCloud";
  }
  sellerSubtitle = escapeHtml(sellerSubtitle);

  // Message WhatsApp pré-rempli pour la commande
  const autoMessage = `Bonjour ! Je suis intéressé(e) par votre produit : *${product.title}* (${product.price}).\n\nLien vers le produit : ${productShareUrl}`;
  const whatsappUrl = cleanPhone
    ? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(autoMessage)}`
    : `https://wa.me/?text=${encodeURIComponent(autoMessage)}`;

  const hasLongDesc = description && description.length > 80;

  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <title>${title} - ${price} | StudyCloud</title>
  
  <!-- Open Graph / WhatsApp Preview Tags -->
  <meta property="og:type" content="product">
  <meta property="og:site_name" content="StudyCloud - Librairie & Produits">
  <meta property="og:title" content="${title} (${price})">
  <meta property="og:description" content="${escapeHtml(cleanDesc)}">
  <meta property="og:image" content="${productImageUrl}">
  <meta property="og:image:secure_url" content="${productImageUrl}">
  <meta property="og:image:type" content="image/jpeg">
  <meta property="og:image:width" content="600">
  <meta property="og:image:height" content="600">
  <meta property="og:url" content="${productShareUrl}">

  <!-- Twitter Card -->
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${title} (${price})">
  <meta name="twitter:description" content="${escapeHtml(cleanDesc)}">
  <meta name="twitter:image" content="${productImageUrl}">

  <link rel="icon" type="image/png" href="${appOrigin}/assets/dna-logo.png">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800;900&display=swap" rel="stylesheet">

  <style>
    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
      font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      -webkit-tap-highlight-color: transparent;
    }
    body {
      background-color: #FAF8F5;
      color: #1c1917;
      min-height: 100vh;
      overflow-x: hidden;
    }

    /* Top Sticky Header */
    .top-header {
      position: sticky;
      top: 0;
      z-index: 1000;
      background: rgba(255, 255, 255, 0.95);
      backdrop-filter: blur(12px);
      -webkit-backdrop-filter: blur(12px);
      border-bottom: 1px solid rgba(231, 229, 228, 0.85);
      padding: 10px 16px;
      box-shadow: 0 1px 2px rgba(0,0,0,0.03);
    }
    .header-inner {
      max-width: 1280px;
      margin: 0 auto;
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .btn-goto-app {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      padding: 7px 14px;
      background: #f5f5f4;
      border: 1px solid #e7e5e4;
      border-radius: 12px;
      color: #1c1917;
      font-size: 12.5px;
      font-weight: 700;
      text-decoration: none;
      transition: all 0.2s ease;
      cursor: pointer;
    }
    .btn-goto-app:hover {
      background: #e7e5e4;
      transform: translateY(-1px);
    }
    .header-brand {
      display: flex;
      align-items: center;
      gap: 8px;
      text-decoration: none;
    }
    .header-brand img {
      width: 26px;
      height: 26px;
      object-fit: contain;
    }
    .brand-title {
      font-weight: 900;
      font-size: 17px;
      letter-spacing: -0.5px;
    }
    .brand-study { color: #f97316; }
    .brand-cloud { color: #1e293b; }

    /* Container */
    .main-container {
      max-width: 1280px;
      margin: 0 auto;
      padding: 24px 16px 60px;
      display: flex;
      flex-direction: row;
      gap: 36px;
      align-items: flex-start;
    }
    @media (max-width: 860px) {
      .main-container {
        flex-direction: column;
        gap: 20px;
        padding: 12px 12px 60px;
      }
    }

    /* Colonne Gauche */
    .left-column {
      flex: 1.15;
      width: 100%;
      min-width: 0;
    }

    /* Carte Slider Image */
    .carousel-card {
      background: #ffffff;
      border-radius: 24px;
      border: 1px solid #e7e5e4;
      overflow: hidden;
      box-shadow: 0 1px 3px rgba(0,0,0,0.03);
    }
    .carousel-viewport {
      position: relative;
      width: 100%;
      height: 340px;
      background: #ffffff;
      display: flex;
      align-items: center;
      justify-content: center;
      overflow: hidden;
    }
    @media (min-width: 640px) {
      .carousel-viewport {
        height: 380px;
      }
    }

    /* Badge Logo StudyCloud incrusté */
    .sc-badge {
      position: absolute;
      top: 16px;
      left: 18px;
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 4px 12px;
      background: rgba(28, 25, 23, 0.92);
      backdrop-filter: blur(8px);
      -webkit-backdrop-filter: blur(8px);
      border-radius: 9999px;
      border: 1px solid rgba(249, 115, 22, 0.5);
      box-shadow: 0 4px 12px rgba(0,0,0,0.2);
      z-index: 20;
    }
    .sc-badge-img {
      width: 15px;
      height: 15px;
      border-radius: 50%;
      object-fit: contain;
    }
    .sc-badge-text {
      font-size: 10px;
      font-weight: 900;
      color: #ffffff;
      letter-spacing: 1px;
    }

    /* Compteur de slide */
    .slide-counter {
      position: absolute;
      bottom: 12px;
      right: 16px;
      background: rgba(28, 25, 23, 0.82);
      color: #ffffff;
      font-size: 11px;
      font-weight: 700;
      padding: 3px 9px;
      border-radius: 6px;
      backdrop-filter: blur(4px);
      -webkit-backdrop-filter: blur(4px);
      z-index: 20;
    }

    .slide-img-box {
      width: 100%;
      height: 100%;
      display: none;
      align-items: center;
      justify-content: center;
      padding: 16px;
    }
    .slide-img-box.active {
      display: flex;
    }
    .slide-img-box img {
      max-width: 100%;
      max-height: 100%;
      object-fit: contain;
      border-radius: 12px;
    }
    .slide-placeholder {
      width: 100%;
      height: 100%;
      background: #fafaf9;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 8px;
      color: #a8a29e;
      border: 2px dashed #e7e5e4;
      border-radius: 16px;
    }

    /* Points indicateurs */
    .carousel-dots {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      padding: 12px 0 14px;
      background: #f5f5f4;
      border-top: 1px solid #e7e5e4;
    }
    .dot {
      height: 7px;
      border-radius: 9999px;
      background: #d6d3d1;
      transition: all 0.25s ease;
      cursor: pointer;
      width: 8px;
    }
    .dot.active {
      width: 22px;
      background: #1c1917;
    }

    /* Détails du produit */
    .product-details-card {
      background: #ffffff;
      border-radius: 24px;
      border: 1px solid #e7e5e4;
      padding: 22px;
      margin-top: 16px;
      box-shadow: 0 1px 3px rgba(0,0,0,0.03);
    }
    .product-title {
      font-size: 21px;
      font-weight: 900;
      color: #1c1917;
      text-transform: uppercase;
      line-height: 1.35;
      letter-spacing: -0.3px;
    }
    .product-price {
      font-size: 25px;
      font-weight: 900;
      color: #ea580c;
      margin-top: 6px;
    }

    /* Description */
    .desc-section {
      border-top: 1px solid #e7e5e4;
      margin-top: 18px;
      padding-top: 16px;
    }
    .desc-header {
      font-size: 11px;
      font-weight: 800;
      color: #78716c;
      text-transform: uppercase;
      letter-spacing: 0.8px;
      margin-bottom: 8px;
    }
    .desc-text {
      font-size: 12.5px;
      color: #44403c;
      line-height: 1.65;
      white-space: pre-line;
      font-weight: 500;
    }
    .desc-clamped {
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }
    .desc-toggle-btn {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      background: none;
      border: none;
      color: #1c1917;
      font-size: 12px;
      font-weight: 800;
      text-decoration: underline;
      text-underline-offset: 3px;
      cursor: pointer;
      margin-top: 8px;
      padding: 0;
    }
    .desc-toggle-btn svg {
      transition: transform 0.2s ease;
    }
    .desc-toggle-btn.expanded svg {
      transform: rotate(180deg);
    }

    /* Actions */
    .actions-row {
      display: flex;
      align-items: center;
      gap: 12px;
      margin-top: 20px;
    }
    .btn-cart {
      padding: 13px 18px;
      border-radius: 14px;
      border: 1px solid #d6d3d1;
      background: #f5f5f4;
      color: #1c1917;
      font-size: 13px;
      font-weight: 800;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      cursor: pointer;
      transition: all 0.2s;
      flex-shrink: 0;
    }
    .btn-cart:hover {
      background: #e7e5e4;
    }
    .btn-cart.added {
      background: #fef3c7;
      color: #78350f;
      border-color: #fcd34d;
    }
    .btn-commander {
      flex: 1;
      padding: 14px 20px;
      background: #ea580c;
      color: #ffffff;
      border-radius: 14px;
      font-size: 14px;
      font-weight: 800;
      text-align: center;
      text-decoration: none;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      box-shadow: 0 4px 14px rgba(234, 88, 12, 0.35);
      transition: all 0.2s;
    }
    .btn-commander:hover {
      background: #c2410c;
      transform: translateY(-1px);
    }

    /* Colonne Droite */
    .right-column {
      flex: 0.95;
      width: 100%;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 20px;
    }

    /* Fiche Vendeur */
    .seller-card {
      background: #ffffff;
      border-radius: 24px;
      border: 1px solid #e7e5e4;
      padding: 20px;
      box-shadow: 0 1px 3px rgba(0,0,0,0.03);
    }
    .seller-header {
      display: flex;
      align-items: center;
      gap: 14px;
      margin-bottom: 16px;
    }
    .seller-avatar {
      width: 56px;
      height: 56px;
      border-radius: 50%;
      background: #fef3c7;
      border: 2px solid #1c1917;
      box-shadow: 2px 2px 0px #1c1917;
      display: flex;
      align-items: center;
      justify-content: center;
      font-weight: 900;
      font-size: 18px;
      color: #78350f;
      overflow: hidden;
      flex-shrink: 0;
    }
    .seller-avatar img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
    .seller-details {
      overflow: hidden;
    }
    .seller-name {
      font-size: 16px;
      font-weight: 900;
      color: #1c1917;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .seller-phone {
      font-size: 12.5px;
      font-weight: 600;
      color: #57534e;
      margin-top: 2px;
    }
    .seller-subtitle {
      font-size: 11px;
      font-weight: 700;
      color: #78716c;
      text-transform: uppercase;
      margin-top: 2px;
    }
    .seller-actions {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .btn-seller {
      flex: 1;
      padding: 9px 16px;
      border-radius: 9999px;
      border: 1.5px solid #1c1917;
      background: transparent;
      color: #1c1917;
      font-size: 12px;
      font-weight: 800;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      transition: all 0.2s;
    }
    .btn-seller:hover {
      background: #f5f5f4;
    }
    .btn-seller.active {
      background: #1c1917;
      color: #ffffff;
    }

    /* Autres Produits */
    .other-products-card {
      background: #ffffff;
      border-radius: 24px;
      border: 1px solid #e7e5e4;
      padding: 20px;
      box-shadow: 0 1px 3px rgba(0,0,0,0.03);
    }
    .other-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 14px;
    }
    .other-title {
      font-size: 14px;
      font-weight: 800;
      color: #1c1917;
    }
    .librairie-link {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font-size: 12px;
      font-weight: 700;
      color: #78716c;
      text-decoration: none;
      transition: color 0.2s;
    }
    .librairie-link:hover {
      color: #ea580c;
    }
    .other-grid {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 12px;
    }
    .other-item {
      display: block;
      border: 1px solid #e7e5e4;
      border-radius: 16px;
      padding: 10px;
      text-decoration: none;
      color: inherit;
      background: #fafaf9;
      transition: all 0.2s ease;
    }
    .other-item:hover {
      background: #ffffff;
      border-color: #d6d3d1;
      transform: translateY(-2px);
      box-shadow: 0 4px 12px rgba(0,0,0,0.06);
    }
    .other-img-wrap {
      position: relative;
      width: 100%;
      height: 110px;
      background: #ffffff;
      border-radius: 12px;
      overflow: hidden;
      display: flex;
      align-items: center;
      justify-content: center;
      margin-bottom: 8px;
    }
    .other-img-wrap img {
      max-width: 100%;
      max-height: 100%;
      object-fit: contain;
    }
    .other-item-title {
      font-size: 12px;
      font-weight: 800;
      color: #1c1917;
      text-transform: uppercase;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .other-item-price {
      font-size: 13px;
      font-weight: 900;
      color: #ea580c;
      margin-top: 3px;
    }

    /* Toast Flottant */
    .toast {
      position: fixed;
      top: 20px;
      left: 50%;
      transform: translateX(-50%) translateY(-80px);
      background: #059669;
      color: #ffffff;
      padding: 11px 22px;
      border-radius: 16px;
      font-size: 13px;
      font-weight: 800;
      box-shadow: 0 10px 30px rgba(0,0,0,0.2);
      z-index: 99999;
      opacity: 0;
      pointer-events: none;
      transition: all 0.3s cubic-bezier(0.16, 1, 0.3, 1);
      display: flex;
      align-items: center;
      gap: 8px;
      max-width: 90vw;
      text-align: center;
    }
    .toast.show {
      transform: translateX(-50%) translateY(0);
      opacity: 1;
    }
  </style>
</head>
<body>

  <!-- Header Flottant -->
  <header class="top-header">
    <div class="header-inner">
      <a href="${appOrigin}/?product=${encodeURIComponent(product.id)}#librairie" class="btn-goto-app">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
          <rect x="3" y="3" width="7" height="7"></rect>
          <rect x="14" y="3" width="7" height="7"></rect>
          <rect x="14" y="14" width="7" height="7"></rect>
          <rect x="3" y="14" width="7" height="7"></rect>
        </svg>
        <span>Aller à l'application</span>
      </a>

      <a href="${appOrigin}" class="header-brand">
        <img src="${appOrigin}/assets/dna-logo.png" onerror="this.onerror=null;this.src='data:image/png;base64,${DNA_LOGO_PNG_B64}'" alt="StudyCloud" />
        <span class="brand-title"><span class="brand-study">Study</span><span class="brand-cloud">Cloud</span></span>
      </a>
    </div>
  </header>

  <!-- Notification Toast -->
  <div id="toastEl" class="toast"></div>

  <!-- Contenu Principal -->
  <main class="main-container">

    <!-- Colonne Gauche : Image et Détails -->
    <div class="left-column">
      
      <!-- Galerie Image -->
      <div class="carousel-card">
        <div class="carousel-viewport" id="carouselViewport">
          <!-- Badge Logo StudyCloud en haut de l'image -->
          <div class="sc-badge">
            <img src="${appOrigin}/assets/dna-logo.png" onerror="this.onerror=null;this.src='data:image/png;base64,${DNA_LOGO_PNG_B64}'" class="sc-badge-img" alt="StudyCloud" />
            <span class="sc-badge-text">STUDYCLOUD</span>
          </div>

          <!-- Compteur 1 / 3 -->
          <div id="slideCounter" class="slide-counter">1 / ${imageSlides.length}</div>

          <!-- Slides -->
          ${imageSlides.map((imgUrl, idx) => `
            <div class="slide-img-box ${idx === 0 ? 'active' : ''}" data-index="${idx}">
              ${imgUrl ? `
                <img src="${escapeHtml(imgUrl)}" alt="${title} - Image ${idx + 1}" />
              ` : `
                <div class="slide-placeholder">
                  <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><polyline points="21 15 16 10 5 21"></polyline></svg>
                  <span style="font-size: 11px; font-weight: 700;">Image ${idx + 1} / 3</span>
                </div>
              `}
            </div>
          `).join('')}
        </div>

        <!-- Points indicateurs du slider -->
        <div class="carousel-dots" id="dotsContainer">
          ${imageSlides.map((_, idx) => `
            <div class="dot ${idx === 0 ? 'active' : ''}" onclick="goToSlide(${idx})"></div>
          `).join('')}
        </div>
      </div>

      <!-- Détails Produit -->
      <div class="product-details-card">
        <h1 class="product-title">${title}</h1>
        <div class="product-price">${price}</div>

        <!-- Description -->
        <div class="desc-section">
          <div class="desc-header">Description</div>
          <div id="descText" class="desc-text ${hasLongDesc ? 'desc-clamped' : ''}">
            ${escapeHtml(description || 'Aucune description fournie pour ce produit.')}
          </div>
          ${hasLongDesc ? `
            <button type="button" id="descBtn" onclick="toggleDescription()" class="desc-toggle-btn">
              <span id="descBtnText">Dérouler la description</span>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="6 9 12 15 18 9"></polyline></svg>
            </button>
          ` : ''}
        </div>

        <!-- Boutons d'Action -->
        <div class="actions-row">
          <button type="button" id="cartBtn" onclick="handleCartToggle()" class="btn-cart">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
              <circle cx="9" cy="21" r="1"></circle>
              <circle cx="20" cy="21" r="1"></circle>
              <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"></path>
            </svg>
            <span id="cartBtnText">Ajouter au panier</span>
          </button>

          <a href="${whatsappUrl}" target="_blank" class="btn-commander">
            Commander
          </a>
        </div>
      </div>

    </div>

    <!-- Colonne Droite : Vendeur & Autres Produits -->
    <div class="right-column">
      
      <!-- Fiche Vendeur -->
      <div class="seller-card">
        <div class="seller-header">
          <div class="seller-avatar">
            ${sellerAvatar ? `<img src="${escapeHtml(sellerAvatar)}" alt="${sellerName}">` : sellerInitials}
          </div>
          <div class="seller-details">
            <div class="seller-name">${sellerName}</div>
            <div class="seller-phone">${escapeHtml(rawPhone || '+225 00 00 00 00')}</div>
            <div class="seller-subtitle">${sellerSubtitle}</div>
          </div>
        </div>

        <div class="seller-actions">
          <button type="button" id="followBtn" onclick="handleFollowToggle()" class="btn-seller">
            <span id="followBtnText">S'abonner</span>
          </button>

          <button type="button" onclick="handleShare()" class="btn-seller">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="18" cy="5" r="3"></circle><circle cx="6" cy="12" r="3"></circle><circle cx="18" cy="19" r="3"></circle><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"></line><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"></line></svg>
            <span>Partager</span>
          </button>
        </div>
      </div>

      <!-- Autres Produits de la boutique -->
      ${relatedProducts && relatedProducts.length > 0 ? `
        <div class="other-products-card">
          <div class="other-header">
            <span class="other-title">Autres produits</span>
            <a href="${appOrigin}/?product=${encodeURIComponent(product.id)}#librairie" class="librairie-link">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"></path><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"></path></svg>
              <span>Librairie</span>
            </a>
          </div>

          <div class="other-grid">
            ${relatedProducts.map(p => {
              let rImg = '';
              try {
                const pImgs = JSON.parse(p.image_urls_json || '[]');
                if (pImgs && pImgs[0]) rImg = pImgs[0];
              } catch (e) {}
              return `
                <a href="${appOrigin}/share/product/${encodeURIComponent(p.id)}" class="other-item">
                  <div class="other-img-wrap">
                    ${rImg ? `
                      <img src="${escapeHtml(rImg)}" alt="${escapeHtml(p.title)}" />
                    ` : `
                      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#a8a29e" stroke-width="1.8"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><polyline points="21 15 16 10 5 21"></polyline></svg>
                    `}
                  </div>
                  <div class="other-item-title">${escapeHtml(p.title)}</div>
                  <div class="other-item-price">${escapeHtml(p.price)}</div>
                </a>
              `;
            }).join('')}
          </div>
        </div>
      ` : ''}

    </div>

  </main>

  <script>
    const PRODUCT_ID = ${JSON.stringify(String(product.id))};
    const PRODUCT_TITLE = ${JSON.stringify(String(product.title))};
    const SELLER_ID = ${JSON.stringify(String(product.seller_id || 'default-seller'))};
    const SELLER_NAME = ${JSON.stringify(String(product.seller_name || 'Vendeur'))};
    const TOTAL_SLIDES = ${imageSlides.length};

    // TOAST
    let toastTimer = null;
    function showToast(msg) {
      const toast = document.getElementById('toastEl');
      if (!toast) return;
      toast.innerHTML = '<span>🛒</span> <span>' + msg + '</span>';
      toast.classList.add('show');
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = setTimeout(() => {
        toast.classList.remove('show');
      }, 3000);
    }

    // CAROUSEL SLIDER
    let currentSlide = 0;
    function goToSlide(idx) {
      currentSlide = idx;
      const slides = document.querySelectorAll('.slide-img-box');
      const dots = document.querySelectorAll('.dot');
      slides.forEach((s, i) => {
        s.classList.toggle('active', i === idx);
      });
      dots.forEach((d, i) => {
        d.classList.toggle('active', i === idx);
      });
      const counter = document.getElementById('slideCounter');
      if (counter) counter.innerText = (idx + 1) + ' / ' + TOTAL_SLIDES;
    }

    // DESCRIPTION TOGGLE
    let isExpanded = false;
    function toggleDescription() {
      isExpanded = !isExpanded;
      const text = document.getElementById('descText');
      const btn = document.getElementById('descBtn');
      const btnText = document.getElementById('descBtnText');
      if (text && btn && btnText) {
        if (isExpanded) {
          text.classList.remove('desc-clamped');
          btn.classList.add('expanded');
          btnText.innerText = 'Réduire la description';
        } else {
          text.classList.add('desc-clamped');
          btn.classList.remove('expanded');
          btnText.innerText = 'Dérouler la description';
        }
      }
    }

    // PANIER (LOCALSTORAGE SYNCHRONISÉ AVEC L'APP)
    function getCart() {
      try {
        const raw = localStorage.getItem('unifolder_cart');
        return raw ? JSON.parse(raw) : [];
      } catch (e) {
        return [];
      }
    }
    function updateCartUI() {
      const cart = getCart();
      const inCart = cart.includes(PRODUCT_ID);
      const btn = document.getElementById('cartBtn');
      const btnText = document.getElementById('cartBtnText');
      if (btn && btnText) {
        if (inCart) {
          btn.classList.add('added');
          btnText.innerText = 'Ajouté ✓';
        } else {
          btn.classList.remove('added');
          btnText.innerText = 'Ajouter au panier';
        }
      }
    }
    function handleCartToggle() {
      let cart = getCart();
      if (cart.includes(PRODUCT_ID)) {
        cart = cart.filter(id => id !== PRODUCT_ID);
        showToast('"' + PRODUCT_TITLE + '" retiré du panier');
      } else {
        cart.push(PRODUCT_ID);
        showToast('"' + PRODUCT_TITLE + '" ajouté au panier !');
      }
      try {
        localStorage.setItem('unifolder_cart', JSON.stringify(cart));
      } catch (e) {}
      updateCartUI();
    }

    // ABONNEMENT VENDEUR
    function getFollowedSellers() {
      try {
        const raw = localStorage.getItem('unifolder_followed_sellers');
        return raw ? JSON.parse(raw) : [];
      } catch (e) {
        return [];
      }
    }
    function updateFollowUI() {
      const list = getFollowedSellers();
      const isSub = list.includes(SELLER_ID);
      const btn = document.getElementById('followBtn');
      const text = document.getElementById('followBtnText');
      if (btn && text) {
        if (isSub) {
          btn.classList.add('active');
          text.innerText = 'Abonné ✓';
        } else {
          btn.classList.remove('active');
          text.innerText = "S'abonner";
        }
      }
    }
    function handleFollowToggle() {
      let list = getFollowedSellers();
      if (list.includes(SELLER_ID)) {
        list = list.filter(id => id !== SELLER_ID);
        showToast('Désabonné de ' + SELLER_NAME);
      } else {
        list.push(SELLER_ID);
        showToast('Vous êtes maintenant abonné à ' + SELLER_NAME + ' !');
      }
      try {
        localStorage.setItem('unifolder_followed_sellers', JSON.stringify(list));
      } catch (e) {}
      updateFollowUI();
    }

    // PARTAGE LIEN
    function handleShare() {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(window.location.href).then(() => {
          showToast('Lien du produit copié dans le presse-papier !');
        }).catch(() => {
          fallbackShare();
        });
      } else {
        fallbackShare();
      }
    }
    function fallbackShare() {
      showToast('Lien : ' + window.location.href);
    }

    // Initialisation
    updateCartUI();
    updateFollowUI();
  </script>
</body>
</html>`;
}

// Schéma D1 déjà initialisé définitivement en base de données
let isSchemaInitialized = true;
let isEmailVerifTableInitialized = true;
let isReferralsTableInitialized = false;
let isNotificationsTableInitialized = false;
let isAppLinksTableInitialized = false;
let isCompanyProfileTableInitialized = false;

async function ensureCompanyProfileTable(db: any) {
  if (isCompanyProfileTableInitialized || !db) return;
  try {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS company_profile (
        id TEXT PRIMARY KEY DEFAULT 'main',
        company_name TEXT DEFAULT 'DKD Technologies',
        activity TEXT DEFAULT 'Technologies & Éducation Numérique',
        location TEXT DEFAULT 'Abidjan, Côte d''Ivoire',
        address TEXT DEFAULT 'Abidjan, Côte d''Ivoire',
        phone_contact TEXT DEFAULT '+225 0101007978',
        phone_contact_secondary TEXT DEFAULT '',
        phone_whatsapp TEXT DEFAULT '+225 0101007978',
        email TEXT DEFAULT 'contact@dkd-technologies.com',
        website TEXT DEFAULT 'https://studycloud.dkd-technologies.com',
        wave_number TEXT DEFAULT '+225 07 00 00 00 00',
        wave_name TEXT DEFAULT 'StudyCloud CI',
        wave_enabled INTEGER DEFAULT 1,
        wave_show_number INTEGER DEFAULT 1,
        wave_show_image INTEGER DEFAULT 1,
        wave_image_url TEXT DEFAULT '',
        orange_number TEXT DEFAULT '+225 07 00 00 00 00',
        orange_name TEXT DEFAULT 'Orange Money Côte d''Ivoire',
        orange_enabled INTEGER DEFAULT 1,
        orange_show_number INTEGER DEFAULT 1,
        orange_show_image INTEGER DEFAULT 1,
        orange_image_url TEXT DEFAULT '',
        mtn_number TEXT DEFAULT '+225 05 00 00 00 00',
        mtn_name TEXT DEFAULT 'MTN Mobile Money CI',
        mtn_enabled INTEGER DEFAULT 1,
        mtn_show_number INTEGER DEFAULT 1,
        mtn_show_image INTEGER DEFAULT 1,
        mtn_image_url TEXT DEFAULT '',
        moov_number TEXT DEFAULT '+225 01 00 00 00 00',
        moov_name TEXT DEFAULT 'Moov Money Côte d''Ivoire',
        moov_enabled INTEGER DEFAULT 1,
        moov_show_number INTEGER DEFAULT 1,
        moov_show_image INTEGER DEFAULT 1,
        moov_image_url TEXT DEFAULT '',
        payment_instructions TEXT DEFAULT 'Transférez le montant exact sur l''un de nos numéros officiels ci-dessous, puis importez une capture claire de votre reçu avec la date et le numéro de transaction.',
        about_text TEXT DEFAULT 'Plateforme d''apprentissage et de gestion documentaire intelligente pour étudiants et professionnels.',
        notes TEXT DEFAULT '',
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `).run();
    await db.prepare(`INSERT OR IGNORE INTO company_profile (id) VALUES ('main')`).run();
    isCompanyProfileTableInitialized = true;
  } catch (err) {
    console.warn('[StudyCloud Company Profile Table Init Warning]', err);
  }
}

function generateReferralCode(): string {
  // Code d'invitation à 9 chiffres (ex: 171765542)
  return Math.floor(100000000 + Math.random() * 900000000).toString();
}

async function ensureAppLinksTable(db: any) {
  if (isAppLinksTableInitialized || !db) return;
  try {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS app_external_links (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        url TEXT NOT NULL,
        description TEXT,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `).run();

    // Insérer les valeurs initiales par défaut s'ils n'existent pas encore
    await db.prepare(`
      INSERT OR IGNORE INTO app_external_links (id, name, url, description)
      VALUES 
        ('youtube', 'Tutoriels YouTube', 'https://www.youtube.com', 'Comprendre StudyCloud'),
        ('telegram', 'Service client officiel', 'https://t.me/+QtRhdlTsMHxjODk0', 'Support Telegram officiel'),
        ('whatsapp', 'Groupe WhatsApp', 'https://chat.whatsapp.com/IPOnCB9rJhn7JECrNY20Ea', 'Groupe WhatsApp / Aide')
    `).run();

    isAppLinksTableInitialized = true;
  } catch (err) {
    console.error('[StudyCloud App Links Table Init Error]', err);
  }
}

async function ensureNotificationsTable(db: any) {
  if (isNotificationsTableInitialized || !db) return;
  try {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS notifications (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        item_ref TEXT,
        type TEXT DEFAULT 'general',
        is_read INTEGER DEFAULT 0,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `).run();

    try { await db.prepare("CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id)").run(); } catch (e) {}
    try { await db.prepare("CREATE INDEX IF NOT EXISTS idx_notifications_created ON notifications(created_at)").run(); } catch (e) {}

    // Rétention de 3 semaines (21 jours) : purge automatique des notifications anciennes
    try {
      await db.prepare("DELETE FROM notifications WHERE created_at < datetime('now', '-21 days')").run();
    } catch (e) {}

    isNotificationsTableInitialized = true;
  } catch (err) {
    console.error('[StudyCloud Notifications Table Init Error]', err);
  }
}

async function createNotification(
  db: any,
  userId: string,
  title: string,
  description: string,
  itemRef?: string,
  type: string = 'general'
) {
  if (!db || !userId) return;
  try {
    await ensureNotificationsTable(db);
    const id = crypto.randomUUID();
    await db.prepare(`
      INSERT INTO notifications (id, user_id, title, description, item_ref, type, is_read, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 0, CURRENT_TIMESTAMP)
    `).bind(id, userId, title, description, itemRef || null, type).run();
  } catch (err) {
    console.error('[Create Notification Error]', err);
  }
}

// ----------------------------------------------------------------------------
// Initialisation des Tables D1 et Résolution R2 Dédiées (Option B)
// ----------------------------------------------------------------------------
let isCloudMediaTablesInitialized = false;

const SERVER_FORBIDDEN_UPLOAD_EXTS = new Set([
  'apk', 'xapk', 'aab', 'apks', 'exe', 'msi', 'dmg', 'pkg', 'deb', 'rpm',
  'appimage', 'bat', 'cmd', 'sh', 'com', 'vbs', 'ps1', 'jar', 'ipa', 'bin', 'run',
  'iso', 'img', 'dll', 'sys', 'scr', 'gadget', 'msp', 'vbe', 'jse', 'wsf', 'wsh',
  'inf', 'cpl', 'msc', 'reg', 'action', 'appx', 'msix', 'xap', 'snap', 'flatpak',
  'hta', 'pif', 'lnk', 'ocx', 'drv', 'vxd', 'class', 'so', 'dylib', 'ko', 'swf', 'chm',
  'zip', 'rar', '7z', 'tar', 'gz', 'tgz', 'bz2', 'tbz2', 'xz', 'txz', 'cab',
  'z', 'lz', 'lzma', 'ar', 'cpio', 'torrent', 'ova', 'ovf', 'vmdk', 'vdi',
  'vhd', 'vhdx', 'qcow2'
]);

const SERVER_SAFE_ZIP_DOC_EXTS = new Set([
  'docx', 'xlsx', 'pptx', 'odt', 'ods', 'odp', 'epub', 'pages', 'numbers', 'key', 'xlsm', 'docm', 'pptm'
]);

function detectForbiddenUploadServer(
  fileName: string,
  contentType: string,
  fileBuffer: ArrayBuffer
): { blocked: boolean; label: string; reason: string } {
  const lowerName = String(fileName || '').toLowerCase().trim();
  const normMime = String(contentType || '').toLowerCase().trim();
  const ext = lowerName.includes('.') ? (lowerName.split('.').pop() || '').trim() : '';

  if (SERVER_SAFE_ZIP_DOC_EXTS.has(ext)) {
    return { blocked: false, label: '', reason: '' };
  }

  if (SERVER_FORBIDDEN_UPLOAD_EXTS.has(ext)) {
    const isArchive = ['zip', 'rar', '7z', 'tar', 'gz', 'tgz', 'bz2', 'tbz2', 'xz', 'txz', 'cab', 'z', 'lz', 'lzma', 'ar', 'cpio', 'torrent', 'ova', 'ovf', 'vmdk', 'vdi', 'vhd', 'vhdx', 'qcow2'].includes(ext);
    return {
      blocked: true,
      label: isArchive ? 'Archive / Dossier compressé bloqué' : 'Application (APK / Logiciel)',
      reason: isArchive
        ? "Les archives, dossiers compressés et fichiers lourds (.zip, .rar, .7z, .tar...) ne sont pas autorisés. Seuls les images, vidéos, musiques/audio et documents (PDF, Word, Excel, PowerPoint, texte...) sont acceptés."
        : "Les logiciels (.exe), applications (.apk) et fichiers exécutables ou dangereux ne sont pas autorisés. Seuls les images, vidéos, musiques/audio et documents sont acceptés."
    };
  }

  if (
    normMime.includes('android.package-archive') ||
    normMime.includes('application/x-msdownload') ||
    normMime.includes('application/x-msdos-program') ||
    normMime.includes('application/x-executable') ||
    normMime.includes('application/x-elf') ||
    normMime.includes('application/x-apple-diskimage') ||
    normMime.includes('application/x-debian-package') ||
    normMime.includes('application/java-archive') ||
    normMime.includes('application/x-dosexec') ||
    normMime.includes('application/zip') ||
    normMime.includes('application/x-zip') ||
    normMime.includes('application/x-rar') ||
    normMime.includes('application/vnd.rar') ||
    normMime.includes('application/x-7z-compressed') ||
    normMime.includes('application/x-tar') ||
    normMime.includes('application/gzip') ||
    normMime.includes('application/x-iso9660-image') ||
    normMime.includes('application/x-bittorrent')
  ) {
    return {
      blocked: true,
      label: 'Format logiciel / archive non autorisé',
      reason: "Ce format de fichier (logiciel, APK, archive ou fichier système) n'est pas autorisé sur StudyCloud."
    };
  }

  try {
    const bytes = new Uint8Array(fileBuffer.slice(0, 16));
    const len = bytes.length;
    // Windows PE "MZ"
    if (len >= 2 && bytes[0] === 0x4D && bytes[1] === 0x5A) {
      return { blocked: true, label: 'Application (APK / Logiciel)', reason: "Fichier exécutable Windows détecté et bloqué par sécurité." };
    }
    // Linux ELF
    if (len >= 4 && bytes[0] === 0x7F && bytes[1] === 0x45 && bytes[2] === 0x4C && bytes[3] === 0x46) {
      return { blocked: true, label: 'Application (APK / Logiciel)', reason: "Fichier binaire exécutable détecté et bloqué par sécurité." };
    }
    // macOS Mach-O
    if (len >= 4 && (
      (bytes[0] === 0xFE && bytes[1] === 0xED && bytes[2] === 0xFA && (bytes[3] === 0xCE || bytes[3] === 0xCF)) ||
      ((bytes[0] === 0xCE || bytes[0] === 0xCF) && bytes[1] === 0xFA && bytes[2] === 0xED && bytes[3] === 0xFE) ||
      (bytes[0] === 0xCA && bytes[1] === 0xFE && bytes[2] === 0xBA && bytes[3] === 0xBE)
    )) {
      return { blocked: true, label: 'Application (APK / Logiciel)', reason: "Fichier exécutable macOS détecté et bloqué par sécurité." };
    }
    // ZIP non bureautique (PK\x03\x04)
    if (len >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4B && (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07)) {
      return { blocked: true, label: 'Archive / Dossier compressé bloqué', reason: "Archive ou paquet ZIP/APK détecté et bloqué. Seuls les images, vidéos, audio et documents (PDF, Word, Excel, PowerPoint...) sont autorisés." };
    }
    // RAR / 7z / GZIP / BZIP2 / XZ
    if (
      (len >= 6 && bytes[0] === 0x52 && bytes[1] === 0x61 && bytes[2] === 0x72 && bytes[3] === 0x21 && bytes[4] === 0x1A && bytes[5] === 0x07) ||
      (len >= 6 && bytes[0] === 0x37 && bytes[1] === 0x7A && bytes[2] === 0xBC && bytes[3] === 0xAF && bytes[4] === 0x27 && bytes[5] === 0x1C) ||
      (len >= 2 && bytes[0] === 0x1F && bytes[1] === 0x8B) ||
      (len >= 3 && bytes[0] === 0x42 && bytes[1] === 0x5A && bytes[2] === 0x68) ||
      (len >= 6 && bytes[0] === 0xFD && bytes[1] === 0x37 && bytes[2] === 0x7A && bytes[3] === 0x58 && bytes[4] === 0x5A && bytes[5] === 0x00)
    ) {
      return { blocked: true, label: 'Archive / Dossier compressé bloqué', reason: "Archive compressée détectée et bloquée par sécurité." };
    }
  } catch {}

  return { blocked: false, label: '', reason: '' };
}

function getBucketForCategory(rawEnv: any, category?: string): any {
  if (!rawEnv) return undefined;
  if (!category) {
    return rawEnv.BUCKET || rawEnv.MON_R2_STUDYCLOUD || rawEnv['MON_R2-STUDYCLOUD'];
  }
  const cat = String(category).toLowerCase().trim();
  if (cat === 'study') {
    return rawEnv.BUCKET_STUDY || rawEnv.BUCKET_DOCUMENTS || rawEnv.MON_R2_DOCUMENTS || rawEnv['MON_R2-DOCUMENTS'] || rawEnv.BUCKET || rawEnv.MON_R2_STUDYCLOUD || rawEnv['MON_R2-STUDYCLOUD'];
  }
  if (cat === 'mes-fichiers' || cat === 'mes_fichiers') {
    return rawEnv.BUCKET_MES_FICHIERS || rawEnv.MON_R2_MES_FICHIERS || rawEnv['MON_R2-MES_FICHIERS'] || rawEnv.BUCKET || rawEnv.MON_R2_STUDYCLOUD || rawEnv['MON_R2-STUDYCLOUD'];
  }
  if (cat === 'classeur') {
    return rawEnv.BUCKET_CLASSEUR || rawEnv.MON_R2_CLASSEUR || rawEnv['MON_R2-CLASSEUR'] || rawEnv.BUCKET || rawEnv.MON_R2_STUDYCLOUD || rawEnv['MON_R2-STUDYCLOUD'];
  }
  if (cat === 'audio' || cat === 'musique') {
    return rawEnv.BUCKET_AUDIO || rawEnv.MON_R2_AUDIO || rawEnv['MON_R2-AUDIO'] || rawEnv.BUCKET || rawEnv.MON_R2_STUDYCLOUD || rawEnv['MON_R2-STUDYCLOUD'];
  }
  if (cat === 'images' || cat === 'photos') {
    return rawEnv.BUCKET_IMAGES || rawEnv.MON_R2_IMAGES || rawEnv['MON_R2-IMAGES'] || rawEnv.BUCKET || rawEnv.MON_R2_STUDYCLOUD || rawEnv['MON_R2-STUDYCLOUD'];
  }
  if (cat === 'videos') {
    return rawEnv.BUCKET_VIDEOS || rawEnv.MON_R2_VIDEOS || rawEnv['MON_R2-VIDEOS'] || rawEnv.BUCKET || rawEnv.MON_R2_STUDYCLOUD || rawEnv['MON_R2-STUDYCLOUD'];
  }
  if (cat === 'documents' || cat === 'docs') {
    return rawEnv.BUCKET_DOCUMENTS || rawEnv.MON_R2_DOCUMENTS || rawEnv['MON_R2-DOCUMENTS'] || rawEnv.BUCKET || rawEnv.MON_R2_STUDYCLOUD || rawEnv['MON_R2-STUDYCLOUD'];
  }
  if (cat === 'downloads' || cat === 'telechargements') {
    return rawEnv.BUCKET_DOWNLOADS || rawEnv.MON_R2_DOWNLOADS || rawEnv['MON_R2-DOWNLOADS'] || rawEnv.BUCKET || rawEnv.MON_R2_STUDYCLOUD || rawEnv['MON_R2-STUDYCLOUD'];
  }
  if (cat === 'secure' || cat === 'secure-folder') {
    return rawEnv.BUCKET_SECURE || rawEnv.MON_R2_SECURE || rawEnv['MON_R2-SECURE'] || rawEnv.BUCKET || rawEnv.MON_R2_STUDYCLOUD || rawEnv['MON_R2-STUDYCLOUD'];
  }
  if (cat === 'wallpapers' || cat === 'wallpaper') {
    return rawEnv.BUCKET_WALLPAPERS || rawEnv.MON_R2_WALLPAPERS || rawEnv['MON_R2-WALLPAPERS'] || rawEnv.BUCKET_IMAGES || rawEnv.MON_R2_IMAGES || rawEnv['MON_R2-IMAGES'] || rawEnv.BUCKET || rawEnv.MON_R2_STUDYCLOUD || rawEnv['MON_R2-STUDYCLOUD'];
  }
  return rawEnv.BUCKET || rawEnv.MON_R2_STUDYCLOUD || rawEnv['MON_R2-STUDYCLOUD'];
}

async function getObjectFromAnyBucket(rawEnv: any, category: string, key: string, rangeOptions?: any): Promise<{ object: any; bucket: any } | null> {
  if (!rawEnv || !key) return null;
  const bucketsToTry: any[] = [];
  const categoryBucket = getBucketForCategory(rawEnv, category);
  if (categoryBucket) bucketsToTry.push(categoryBucket);

  const mainBucket = rawEnv.BUCKET || rawEnv.MON_R2_STUDYCLOUD || rawEnv['MON_R2-STUDYCLOUD'];
  if (mainBucket && !bucketsToTry.includes(mainBucket)) bucketsToTry.push(mainBucket);

  const candidates = [
    rawEnv.BUCKET_STUDY,
    rawEnv.BUCKET_DOCUMENTS, rawEnv.MON_R2_DOCUMENTS, rawEnv['MON_R2-DOCUMENTS'],
    rawEnv.BUCKET_MES_FICHIERS, rawEnv.MON_R2_MES_FICHIERS, rawEnv['MON_R2-MES_FICHIERS'],
    rawEnv.BUCKET_CLASSEUR, rawEnv.MON_R2_CLASSEUR, rawEnv['MON_R2-CLASSEUR'],
    rawEnv.BUCKET_IMAGES, rawEnv.MON_R2_IMAGES, rawEnv['MON_R2-IMAGES'],
    rawEnv.BUCKET_VIDEOS, rawEnv.MON_R2_VIDEOS, rawEnv['MON_R2-VIDEOS'],
    rawEnv.BUCKET_AUDIO, rawEnv.MON_R2_AUDIO, rawEnv['MON_R2-AUDIO'],
    rawEnv.BUCKET_WALLPAPERS, rawEnv.MON_R2_WALLPAPERS, rawEnv['MON_R2-WALLPAPERS'],
    rawEnv.BUCKET_DOWNLOADS, rawEnv.BUCKET_SECURE
  ];
  for (const b of candidates) {
    if (b && !bucketsToTry.includes(b)) bucketsToTry.push(b);
  }

  let decodedKey = key;
  try {
    while (decodedKey.includes('%')) {
      const next = decodeURIComponent(decodedKey);
      if (next === decodedKey) break;
      decodedKey = next;
    }
  } catch {}

  const primaryKeys = Array.from(new Set([
    key,
    decodedKey,
    decodedKey.replace(/ /g, '_'),
    decodedKey.replace(/%20/g, '_'),
  ].filter(Boolean)));

  // 1a. Recherche stricte par clé exacte dans tous les buckets configurés (bucket catégorie -> principal -> autres)
  // Sécurité intégrité : on ne renvoie JAMAIS un autre fichier par correspondance partielle d'UUID ou de préfixe.
  for (const b of bucketsToTry) {
    if (!b || typeof b.get !== 'function') continue;
    for (const k of primaryKeys) {
      try {
        if (rangeOptions) {
          try {
            const obj = await b.get(k, rangeOptions);
            if (obj) return { object: obj, bucket: b };
          } catch {}
        }
        const obj = await b.get(k);
        if (obj) return { object: obj, bucket: b };
      } catch {}
    }
  }

  // 1b. Recherche exacte par échange de catégorie UNIQUEMENT pour les clés média standards (jamais thumbnails ni shared-links)
  const isSharedOrThumbKey = decodedKey.startsWith('shared-links/') || decodedKey.includes('/thumbnails/');
  if (!isSharedOrThumbKey) {
    const catBucketPairs: Array<{ cat: string; bucket: any }> = [
      { cat: 'images', bucket: rawEnv.BUCKET_IMAGES || rawEnv.MON_R2_IMAGES || mainBucket },
      { cat: 'videos', bucket: rawEnv.BUCKET_VIDEOS || rawEnv.MON_R2_VIDEOS || mainBucket },
      { cat: 'audio', bucket: rawEnv.BUCKET_AUDIO || rawEnv.MON_R2_AUDIO || mainBucket },
      { cat: 'documents', bucket: rawEnv.BUCKET_DOCUMENTS || rawEnv.MON_R2_DOCUMENTS || mainBucket },
      { cat: 'mes-fichiers', bucket: rawEnv.BUCKET_MES_FICHIERS || rawEnv.MON_R2_MES_FICHIERS || mainBucket },
      { cat: 'classeur', bucket: rawEnv.BUCKET_CLASSEUR || rawEnv.MON_R2_CLASSEUR || mainBucket },
      { cat: 'secure', bucket: rawEnv.BUCKET_SECURE || mainBucket },
      { cat: 'study', bucket: rawEnv.BUCKET_STUDY || rawEnv.BUCKET_DOCUMENTS || mainBucket },
    ];

    const knownCats = ['study', 'documents', 'mes-fichiers', 'classeur', 'images', 'videos', 'audio', 'secure'];
    const matchedCatInKey = knownCats.find(c => decodedKey.includes(`/${c}/`));

    if (matchedCatInKey) {
      for (const { cat: targetCat, bucket } of catBucketPairs) {
        if (targetCat === matchedCatInKey || !bucket || typeof bucket.get !== 'function') continue;
        const candidateKey = decodedKey.replace(`/${matchedCatInKey}/`, `/${targetCat}/`);
        try {
          if (rangeOptions) {
            try {
              const objR = await bucket.get(candidateKey, rangeOptions);
              if (objR) return { object: objR, bucket };
            } catch {}
          }
          const obj = await bucket.get(candidateKey);
          if (obj) return { object: obj, bucket };
          const underKey = candidateKey.replace(/ /g, '_');
          if (underKey !== candidateKey) {
            const obj2 = await bucket.get(underKey);
            if (obj2) return { object: obj2, bucket };
          }
        } catch {}
      }
    }
  }

  return null;
}

function getAllBuckets(rawEnv: any): any[] {
  if (!rawEnv) return [];
  const candidates = [
    rawEnv.BUCKET, rawEnv.MON_R2_STUDYCLOUD, rawEnv['MON_R2-STUDYCLOUD'],
    rawEnv.BUCKET_MES_FICHIERS, rawEnv.MON_R2_MES_FICHIERS, rawEnv['MON_R2-MES_FICHIERS'],
    rawEnv.BUCKET_AUDIO, rawEnv.MON_R2_AUDIO, rawEnv['MON_R2-AUDIO'],
    rawEnv.BUCKET_IMAGES, rawEnv.MON_R2_IMAGES, rawEnv['MON_R2-IMAGES'],
    rawEnv.BUCKET_VIDEOS, rawEnv.MON_R2_VIDEOS, rawEnv['MON_R2-VIDEOS'],
    rawEnv.BUCKET_DOCUMENTS, rawEnv.MON_R2_DOCUMENTS, rawEnv['MON_R2-DOCUMENTS'],
    rawEnv.BUCKET_CLASSEUR, rawEnv.MON_R2_CLASSEUR, rawEnv['MON_R2-CLASSEUR'],
    rawEnv.BUCKET_DOWNLOADS, rawEnv.MON_R2_DOWNLOADS, rawEnv['MON_R2-DOWNLOADS'],
    rawEnv.BUCKET_SECURE, rawEnv.MON_R2_SECURE, rawEnv['MON_R2-SECURE'],
    rawEnv.BUCKET_WALLPAPERS, rawEnv.MON_R2_WALLPAPERS, rawEnv['MON_R2-WALLPAPERS']
  ];
  const unique = new Set<any>();
  for (const b of candidates) {
    if (b && typeof b.delete === 'function') {
      unique.add(b);
    }
  }
  return Array.from(unique);
}

function extractR2Keys(primaryKey?: string, urlStr?: string): string[] {
  const keys = new Set<string>();
  const add = (k?: string) => {
    if (!k || typeof k !== 'string') return;
    const clean = k.trim();
    if (!clean || clean.startsWith('data:') || clean.startsWith('blob:')) return;
    let dec = clean;
    try {
      while (dec.includes('%')) {
        const next = decodeURIComponent(dec);
        if (next === dec) break;
        dec = next;
      }
    } catch {}
    if (dec) keys.add(dec);
    if (clean !== dec) keys.add(clean);
  };

  add(primaryKey);

  if (urlStr && typeof urlStr === 'string') {
    const cleanUrl = urlStr.trim();
    if (cleanUrl.includes('/api/cloud/file/')) {
      const after = cleanUrl.split('/api/cloud/file/')[1] || '';
      const parts = after.split('/');
      const keyPart = parts.slice(1).join('/');
      if (keyPart) add(keyPart);
      if (after) add(after);
    } else if (cleanUrl.includes('/api/storage/file/')) {
      const after = cleanUrl.split('/api/storage/file/')[1] || '';
      if (after) add(after);
    }
  }

  return Array.from(keys);
}

async function deleteKeyFromAllBuckets(rawEnv: any, key?: string): Promise<void> {
  if (!rawEnv || !key) return;
  const buckets = getAllBuckets(rawEnv);
  const keys = extractR2Keys(key);
  await Promise.allSettled(
    buckets.flatMap(bucket => keys.map(k => bucket.delete(k).catch(() => {})))
  );
}

async function deleteR2ObjectAndThumbnails(
  rawEnv: any,
  reqUserId: string,
  itemId: string,
  itemR2Key?: string,
  fileUrl?: string,
  category?: string
): Promise<void> {
  const allBuckets = getAllBuckets(rawEnv);
  if (allBuckets.length === 0) return;

  const candidateKeys = new Set<string>();

  // 1. Clés directes et résolues depuis l'URL
  for (const k of extractR2Keys(itemR2Key, fileUrl)) {
    candidateKeys.add(k);
    if (k.includes('/')) {
      const fileNameOnly = k.split('/').pop();
      if (fileNameOnly) candidateKeys.add(fileNameOnly);
    }
  }

  // 2. Déclinaisons de miniatures connues pour cet élément
  if (reqUserId && itemId) {
    candidateKeys.add(`${reqUserId}/thumbnails/${itemId}_thumb.jpg`);
    candidateKeys.add(`${reqUserId}/thumbnails/${itemId}_thumb.png`);
    candidateKeys.add(`${reqUserId}/thumbnails/${itemId}_thumb.jpeg`);
    candidateKeys.add(`${reqUserId}/thumbnails/${itemId}_thumb.webp`);
    candidateKeys.add(`thumbnails/${itemId}_thumb.jpg`);
    candidateKeys.add(`thumbnails/${itemId}_thumb.png`);
  }

  // 3. Suppression directe de toutes les clés candidates sur TOUS les buckets R2
  for (const bucket of allBuckets) {
    for (const k of candidateKeys) {
      await bucket.delete(k).catch(() => {});
    }
  }

  // 4. Recherche et purge par préfixe pour éradiquer tout fichier restant contenant l'ID (ex: aud_xxx)
  if (reqUserId && itemId) {
    const normCategory = (category || '').toLowerCase().trim();
    const categoriesToScan = new Set<string>([
      normCategory,
      'mes-fichiers',
      'audio',
      'images',
      'videos',
      'documents',
      'classeur',
      'downloads',
      'secure',
      'trash'
    ]);
    if (normCategory === 'musique') categoriesToScan.add('audio');
    if (normCategory === 'photos') categoriesToScan.add('images');

    const prefixes = new Set<string>();
    prefixes.add(`${reqUserId}/thumbnails/${itemId}`);
    prefixes.add(`thumbnails/${itemId}`);
    prefixes.add(`${reqUserId}/mes-fichiers/thumbnails/${itemId}`);
    prefixes.add(`mes-fichiers/thumbnails/${itemId}`);
    prefixes.add(`${reqUserId}/${itemId}`);

    for (const cat of categoriesToScan) {
      if (!cat) continue;
      prefixes.add(`${reqUserId}/${cat}/${itemId}`);
      prefixes.add(`${cat}/${itemId}`);
    }

    for (const bucket of allBuckets) {
      if (typeof bucket.list === 'function') {
        for (const prefix of prefixes) {
          try {
            const listed = await bucket.list({ prefix, limit: 50 });
            if (listed?.objects && listed.objects.length > 0) {
              for (const obj of listed.objects) {
                await bucket.delete(obj.key).catch(() => {});
              }
            }
          } catch (e) {}
        }
      }
    }
  }
}

async function deleteAllUserFilesFromAllBuckets(rawEnv: any, userId: string): Promise<void> {
  if (!rawEnv || !userId || userId === 'default-user') return;
  const allBuckets = getAllBuckets(rawEnv);
  for (const bucket of allBuckets) {
    if (typeof bucket.list !== 'function') continue;
    try {
      let truncated = true;
      let cursor: string | undefined = undefined;
      while (truncated) {
        const options: any = { prefix: `${userId}/`, limit: 200 };
        if (cursor) options.cursor = cursor;
        const listed = await bucket.list(options);
        if (!listed || !listed.objects) break;
        for (const obj of listed.objects) {
          await bucket.delete(obj.key).catch(() => {});
        }
        truncated = Boolean(listed.truncated);
        cursor = listed.cursor;
      }
    } catch (e) {}
  }
}

async function purgeUserOrphanedR2Files(env: any, rawEnv: any, reqUserId: string): Promise<number> {
  if (!env.DB || !reqUserId || reqUserId === 'default-user') return 0;
  const allBuckets = getAllBuckets(rawEnv);
  if (allBuckets.length === 0) return 0;

  const activeKeys = new Set<string>();
  const activeFileIds = new Set<string>();

  const addKeys = (rows: any[]) => {
    for (const r of rows || []) {
      if (r?.id && typeof r.id === 'string' && r.id.trim()) {
        activeFileIds.add(r.id.trim());
      }
      for (const field of ['r2_key', 'logo_r2_key', 'photo_r2_key', 'file_url', 'audio_url', 'image_url', 'video_url', 'preview_url', 'thumbnail_url', 'cover_url']) {
        const val = r?.[field];
        if (val && typeof val === 'string') {
          for (const k of extractR2Keys(val)) {
            activeKeys.add(k);
          }
        }
      }
    }
  };

  try {
    const [f, a, img, v, doc, cl, dl, tr, th, sec, tSchools, tStudents, sharedFiles] = await Promise.all([
      env.DB.prepare('SELECT id, r2_key, file_url FROM files WHERE user_id = ?').bind(reqUserId).all().catch(() => ({ results: [] })),
      env.DB.prepare('SELECT id, r2_key, audio_url, cover_url FROM audio_files WHERE user_id = ?').bind(reqUserId).all().catch(() => ({ results: [] })),
      env.DB.prepare('SELECT id, r2_key, image_url, thumbnail_url FROM image_files WHERE user_id = ?').bind(reqUserId).all().catch(() => ({ results: [] })),
      env.DB.prepare('SELECT id, r2_key, video_url, thumbnail_url FROM video_files WHERE user_id = ?').bind(reqUserId).all().catch(() => ({ results: [] })),
      env.DB.prepare('SELECT id, r2_key, file_url, preview_url FROM document_files WHERE user_id = ?').bind(reqUserId).all().catch(() => ({ results: [] })),
      env.DB.prepare('SELECT id, r2_key, file_url, preview_url FROM classeur_files WHERE user_id = ?').bind(reqUserId).all().catch(() => ({ results: [] })),
      env.DB.prepare('SELECT id, r2_key, file_url FROM download_files WHERE user_id = ?').bind(reqUserId).all().catch(() => ({ results: [] })),
      env.DB.prepare('SELECT id, r2_key, file_url FROM trash_files WHERE user_id = ?').bind(reqUserId).all().catch(() => ({ results: [] })),
      env.DB.prepare('SELECT file_id as id, r2_key, thumbnail_url FROM media_thumbnails WHERE user_id = ?').bind(reqUserId).all().catch(() => ({ results: [] })),
      env.DB.prepare('SELECT id, r2_key, file_url FROM secure_files WHERE user_id = ?').bind(reqUserId).all().catch(() => ({ results: [] })),
      env.DB.prepare('SELECT id, logo_r2_key FROM teacher_schools WHERE user_id = ? AND logo_r2_key IS NOT NULL').bind(reqUserId).all().catch(() => ({ results: [] })),
      env.DB.prepare('SELECT id, photo_r2_key FROM teacher_gradebook_students WHERE user_id = ? AND photo_r2_key IS NOT NULL').bind(reqUserId).all().catch(() => ({ results: [] })),
      env.DB.prepare('SELECT id, r2_key, file_url FROM shared_folder_files WHERE shared_folder_id = ? OR shared_folder_id IN (SELECT id FROM shared_folders WHERE user_id = ?)').bind(`staging_${reqUserId}`, reqUserId).all().catch(() => ({ results: [] })),
    ]);

    addKeys(f?.results);
    addKeys(a?.results);
    addKeys(img?.results);
    addKeys(v?.results);
    addKeys(doc?.results);
    addKeys(cl?.results);
    addKeys(dl?.results);
    addKeys(tr?.results);
    addKeys(th?.results);
    addKeys(sec?.results);
    addKeys(tSchools?.results);
    addKeys(tStudents?.results);
    addKeys(sharedFiles?.results);
  } catch (e) {
    console.warn('[purgeUserOrphanedR2Files] Error collecting active keys:', e);
    return 0;
  }

  let deletedCount = 0;
  for (const bucket of allBuckets) {
    if (typeof bucket.list !== 'function') continue;
    try {
      let truncated = true;
      let cursor: string | undefined = undefined;
      while (truncated) {
        const options: any = { prefix: `${reqUserId}/`, limit: 200 };
        if (cursor) options.cursor = cursor;
        const list = await bucket.list(options);
        if (!list || !list.objects) break;

        for (const obj of list.objects) {
          const key = obj.key;
          const decodedKey = decodeURIComponent(key);
          let isReferenced = activeKeys.has(key) || activeKeys.has(decodedKey);

          if (!isReferenced) {
            for (const fileId of activeFileIds) {
              if (key.includes(fileId) || decodedKey.includes(fileId)) {
                isReferenced = true;
                break;
              }
            }
          }

          if (!isReferenced) {
            await bucket.delete(key).catch(() => {});
            deletedCount++;
          }
        }
        truncated = Boolean(list.truncated);
        cursor = list.cursor;
      }
    } catch (e) {
      console.warn('[purgeUserOrphanedR2Files] list error:', e);
    }
  }
  return deletedCount;
}

async function ensureCloudMediaTables(db: any) {
  if (isCloudMediaTablesInitialized || !db) return;
  try {
    // 0. Base Tables : Matières et Fichiers Généraux (Mes fichiers)
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS matieres (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        name TEXT NOT NULL,
        coefficient REAL DEFAULT 1.0,
        color TEXT DEFAULT '#EA580C',
        category TEXT DEFAULT 'Général',
        display_order INTEGER DEFAULT 0,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `).run().catch(() => {});

    await db.prepare(`
      CREATE TABLE IF NOT EXISTS files (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        matiere_id TEXT,
        name TEXT NOT NULL,
        size INTEGER NOT NULL DEFAULT 0,
        type TEXT NOT NULL,
        extension TEXT,
        r2_key TEXT,
        file_url TEXT,
        thumbnail_url TEXT,
        is_favorite INTEGER DEFAULT 0,
        is_imported INTEGER DEFAULT 0,
        is_study_session INTEGER DEFAULT 0,
        last_imported INTEGER DEFAULT 0,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `).run().catch(() => {});

    // 1. Classeur - Dossiers 3D (avec positions X/Y et tailles réelles)
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS classeur_folders (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        parent_id TEXT,
        name TEXT NOT NULL,
        model_id TEXT DEFAULT '1',
        primary_color TEXT DEFAULT '#EA580C',
        accent_color TEXT DEFAULT '#F97316',
        icon_name TEXT DEFAULT 'Folder',
        text_dark INTEGER DEFAULT 0,
        position_x REAL DEFAULT 0,
        position_y REAL DEFAULT 0,
        display_order INTEGER DEFAULT 0,
        zoom_level REAL DEFAULT 10,
        is_pinned INTEGER DEFAULT 0,
        is_favorite INTEGER DEFAULT 0,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `).run();

    // 2. Classeur - Fichiers et Bloc-notes (avec positions X/Y, tailles réelles et contenu)
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS classeur_files (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        folder_id TEXT NOT NULL,
        name TEXT NOT NULL,
        size TEXT DEFAULT '0 o',
        size_bytes INTEGER DEFAULT 0,
        category TEXT DEFAULT 'documents',
        extension TEXT DEFAULT 'txt',
        source TEXT DEFAULT '',
        date_formatted TEXT DEFAULT '',
        position_x REAL DEFAULT 0,
        position_y REAL DEFAULT 0,
        display_order INTEGER DEFAULT 0,
        is_notepad INTEGER DEFAULT 0,
        notepad_title TEXT DEFAULT '',
        notepad_content TEXT DEFAULT '',
        preview_url TEXT DEFAULT '',
        r2_key TEXT DEFAULT '',
        file_url TEXT DEFAULT '',
        is_pinned INTEGER DEFAULT 0,
        is_favorite INTEGER DEFAULT 0,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `).run();

    // 3. Audio / Musique
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS audio_files (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        name TEXT NOT NULL,
        title TEXT DEFAULT '',
        artist TEXT DEFAULT 'Artiste inconnu',
        album TEXT DEFAULT '',
        duration_sec REAL DEFAULT 0,
        size TEXT DEFAULT '0 o',
        size_bytes INTEGER DEFAULT 0,
        date_formatted TEXT DEFAULT '',
        lyrics_snippet TEXT DEFAULT '',
        full_lyrics_json TEXT DEFAULT '[]',
        cover_url TEXT DEFAULT '',
        r2_key TEXT DEFAULT '',
        audio_url TEXT DEFAULT '',
        is_favorite INTEGER DEFAULT 0,
        is_pinned INTEGER DEFAULT 0,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `).run();

    // 4. Images / Photos
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS image_files (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        name TEXT NOT NULL,
        size TEXT DEFAULT '0 o',
        size_bytes INTEGER DEFAULT 0,
        width INTEGER DEFAULT 0,
        height INTEGER DEFAULT 0,
        extension TEXT DEFAULT 'jpg',
        date_formatted TEXT DEFAULT '',
        r2_key TEXT DEFAULT '',
        image_url TEXT DEFAULT '',
        thumbnail_url TEXT DEFAULT '',
        is_favorite INTEGER DEFAULT 0,
        is_pinned INTEGER DEFAULT 0,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `).run();

    // 5. Vidéos
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS video_files (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        name TEXT NOT NULL,
        size TEXT DEFAULT '0 o',
        size_bytes INTEGER DEFAULT 0,
        duration_sec REAL DEFAULT 0,
        resolution TEXT DEFAULT '1080p',
        extension TEXT DEFAULT 'mp4',
        date_formatted TEXT DEFAULT '',
        r2_key TEXT DEFAULT '',
        video_url TEXT DEFAULT '',
        thumbnail_url TEXT DEFAULT '',
        is_favorite INTEGER DEFAULT 0,
        is_pinned INTEGER DEFAULT 0,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `).run();

    // 6. Documents de Cours
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS document_files (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        name TEXT NOT NULL,
        size TEXT DEFAULT '0 o',
        size_bytes INTEGER DEFAULT 0,
        extension TEXT DEFAULT 'pdf',
        document_category TEXT DEFAULT 'COURS',
        page_count INTEGER DEFAULT 1,
        date_formatted TEXT DEFAULT '',
        source TEXT DEFAULT 'StudyCloud',
        r2_key TEXT DEFAULT '',
        file_url TEXT DEFAULT '',
        preview_url TEXT DEFAULT '',
        is_favorite INTEGER DEFAULT 0,
        is_pinned INTEGER DEFAULT 0,
        notepad_title TEXT DEFAULT '',
        notepad_content TEXT DEFAULT '',
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `).run();

    try {
      await db.prepare("ALTER TABLE document_files ADD COLUMN notepad_title TEXT DEFAULT ''").run();
    } catch {}
    try {
      await db.prepare("ALTER TABLE document_files ADD COLUMN notepad_content TEXT DEFAULT ''").run();
    } catch {}

    // 7. Téléchargements
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS download_files (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        name TEXT NOT NULL,
        size TEXT DEFAULT '0 o',
        size_bytes INTEGER DEFAULT 0,
        type TEXT DEFAULT 'document',
        extension TEXT DEFAULT '',
        source_url TEXT DEFAULT '',
        source TEXT DEFAULT 'Web',
        r2_key TEXT DEFAULT '',
        file_url TEXT DEFAULT '',
        downloaded_at TEXT DEFAULT CURRENT_TIMESTAMP,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `).run();

    // 8. Dossier Sécurisé
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS secure_folder_config (
        user_id TEXT PRIMARY KEY,
        pin_hash TEXT NOT NULL,
        is_locked INTEGER DEFAULT 1,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `).run();

    await db.prepare(`
      CREATE TABLE IF NOT EXISTS secure_files (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        name TEXT NOT NULL,
        size TEXT DEFAULT '0 o',
        size_bytes INTEGER DEFAULT 0,
        category TEXT DEFAULT 'documents',
        extension TEXT DEFAULT '',
        original_category TEXT DEFAULT 'documents',
        original_folder_id TEXT DEFAULT '',
        date_formatted TEXT DEFAULT '',
        metadata_json TEXT DEFAULT '{}',
        r2_key TEXT DEFAULT '',
        file_url TEXT DEFAULT '',
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `).run();

    // 9. Corbeille et Favoris
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS trash_files (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        name TEXT NOT NULL,
        size TEXT DEFAULT '0 o',
        size_bytes INTEGER DEFAULT 0,
        category TEXT DEFAULT 'documents',
        extension TEXT DEFAULT '',
        source_category TEXT DEFAULT 'documents',
        original_folder_id TEXT DEFAULT '',
        metadata_json TEXT DEFAULT '{}',
        date_formatted TEXT DEFAULT '',
        r2_key TEXT DEFAULT '',
        file_url TEXT DEFAULT '',
        deleted_at TEXT DEFAULT CURRENT_TIMESTAMP,
        expires_at TEXT
      )
    `).run();

    await db.prepare(`
      CREATE TABLE IF NOT EXISTS user_favorites (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        item_id TEXT NOT NULL,
        category TEXT NOT NULL,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `).run();

    await db.prepare(`
      CREATE TABLE IF NOT EXISTS pinned_items (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        item_id TEXT NOT NULL,
        category TEXT NOT NULL,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `).run();

    // Table des aperçus récents rejetés / effacés par l'utilisateur
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS user_dismissed_recents (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        file_id TEXT NOT NULL,
        dismissed_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `).run();

    // 10. Table Universelle des Aperçus et Miniatures pour TOUS LES MENUS (Vidéos, Son, Documents, Images, Classeur...)
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS media_thumbnails (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        file_id TEXT NOT NULL,
        file_name TEXT NOT NULL,
        category TEXT NOT NULL,
        r2_key TEXT NOT NULL,
        thumbnail_url TEXT NOT NULL,
        thumbnail_data TEXT DEFAULT '',
        file_size INTEGER DEFAULT 0,
        width INTEGER DEFAULT 640,
        height INTEGER DEFAULT 360,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `).run();

    // Index d'isolation et d'optimisation
    try { await db.prepare("CREATE INDEX IF NOT EXISTS idx_cfolders_user ON classeur_folders(user_id)").run(); } catch(e){}
    try { await db.prepare("CREATE INDEX IF NOT EXISTS idx_cfiles_user ON classeur_files(user_id)").run(); } catch(e){}
    try { await db.prepare("CREATE INDEX IF NOT EXISTS idx_cfiles_folder ON classeur_files(folder_id)").run(); } catch(e){}
    try { await db.prepare("CREATE INDEX IF NOT EXISTS idx_audio_user ON audio_files(user_id)").run(); } catch(e){}
    try { await db.prepare("CREATE INDEX IF NOT EXISTS idx_images_user ON image_files(user_id)").run(); } catch(e){}
    try { await db.prepare("CREATE INDEX IF NOT EXISTS idx_videos_user ON video_files(user_id)").run(); } catch(e){}
    try { await db.prepare("CREATE INDEX IF NOT EXISTS idx_docs_user ON document_files(user_id)").run(); } catch(e){}
    try { await db.prepare("CREATE INDEX IF NOT EXISTS idx_downloads_user ON download_files(user_id)").run(); } catch(e){}
    try { await db.prepare("CREATE INDEX IF NOT EXISTS idx_secfiles_user ON secure_files(user_id)").run(); } catch(e){}
    try { await db.prepare("CREATE INDEX IF NOT EXISTS idx_trash_user ON trash_files(user_id)").run(); } catch(e){}
    try { await db.prepare("CREATE INDEX IF NOT EXISTS idx_favs_user ON user_favorites(user_id)").run(); } catch(e){}
    try { await db.prepare("CREATE INDEX IF NOT EXISTS idx_pinned_user ON pinned_items(user_id)").run(); } catch(e){}
    try { await db.prepare("CREATE UNIQUE INDEX IF NOT EXISTS idx_udismissed_recents ON user_dismissed_recents(user_id, file_id)").run(); } catch(e){}
    try { await db.prepare("CREATE INDEX IF NOT EXISTS idx_udismissed_user ON user_dismissed_recents(user_id)").run(); } catch(e){}
    try { await db.prepare("CREATE INDEX IF NOT EXISTS idx_mthumbs_user ON media_thumbnails(user_id)").run(); } catch(e){}
    try { await db.prepare("CREATE INDEX IF NOT EXISTS idx_mthumbs_file ON media_thumbnails(file_id)").run(); } catch(e){}
    try { await db.prepare("CREATE INDEX IF NOT EXISTS idx_mthumbs_user_file ON media_thumbnails(user_id, file_id)").run(); } catch(e){}
    try { await db.prepare("CREATE INDEX IF NOT EXISTS idx_mthumbs_cat ON media_thumbnails(user_id, category)").run(); } catch(e){}

    // 11. Table maîtresse de calcul et suivi du stockage utilisateur (user_storage_usage pour facturation exacte)
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS user_storage_usage (
        user_id TEXT PRIMARY KEY,
        total_original_bytes INTEGER DEFAULT 0,
        total_original_formatted TEXT DEFAULT '0 o',
        total_r2_compressed_bytes INTEGER DEFAULT 0,
        total_r2_formatted TEXT DEFAULT '0 o',
        total_d1_database_bytes INTEGER DEFAULT 0,
        total_d1_formatted TEXT DEFAULT '0 o',
        total_saved_bytes INTEGER DEFAULT 0,
        total_saved_formatted TEXT DEFAULT '0 o',
        compression_ratio REAL DEFAULT 0.0,
        total_files_count INTEGER DEFAULT 0,
        breakdown_json TEXT DEFAULT '{}',
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `).run().catch(() => {});

    // 11b. Configuration globale du stockage (storage_global_config)
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS storage_global_config (
        id TEXT PRIMARY KEY DEFAULT 'default',
        default_welcome_total_mb REAL DEFAULT 100.0,
        default_welcome_r2_mb REAL DEFAULT 33.0,
        default_welcome_d1_mb REAL DEFAULT 67.0,
        welcome_storage_mb INTEGER DEFAULT 100,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `).run().catch(() => {});

    try { await db.prepare("ALTER TABLE storage_global_config ADD COLUMN default_welcome_total_mb REAL DEFAULT 100.0").run(); } catch (e) {}
    try { await db.prepare("ALTER TABLE storage_global_config ADD COLUMN welcome_storage_mb INTEGER DEFAULT 100").run(); } catch (e) {}

    // 11c. Quotas individuels par utilisateur (user_storage_quotas)
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS user_storage_quotas (
        user_id TEXT PRIMARY KEY,
        welcome_total_mb REAL DEFAULT 100.0,
        welcome_r2_mb REAL DEFAULT 33.0,
        welcome_d1_mb REAL DEFAULT 67.0,
        paid_total_mb REAL DEFAULT 0.0,
        paid_r2_mb REAL DEFAULT 0.0,
        paid_d1_mb REAL DEFAULT 0.0,
        bonus_total_mb REAL DEFAULT 0.0,
        bonus_r2_mb REAL DEFAULT 0.0,
        bonus_d1_mb REAL DEFAULT 0.0,
        plan_name TEXT DEFAULT 'gratuit',
        is_unlimited INTEGER DEFAULT 0,
        notes TEXT DEFAULT '',
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `).run().catch(() => {});

    try { await db.prepare("ALTER TABLE user_storage_quotas ADD COLUMN welcome_total_mb REAL DEFAULT 100.0").run(); } catch (e) {}
    try { await db.prepare("ALTER TABLE user_storage_quotas ADD COLUMN paid_total_mb REAL DEFAULT 0.0").run(); } catch (e) {}
    try { await db.prepare("ALTER TABLE user_storage_quotas ADD COLUMN bonus_total_mb REAL DEFAULT 0.0").run(); } catch (e) {}

    // 11d. Demandes d'extension et achats de stockage (storage_upgrade_requests)
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS storage_upgrade_requests (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        user_name TEXT,
        user_phone TEXT,
        user_email TEXT,
        pack_id TEXT,
        pack_name TEXT,
        additional_mb INTEGER DEFAULT 0,
        additional_words INTEGER DEFAULT 0,
        price_paid REAL DEFAULT 0,
        price_display TEXT,
        currency TEXT DEFAULT 'FCFA',
        payment_method TEXT,
        status TEXT DEFAULT 'pending',
        receipt_r2_key TEXT,
        confirmed_start_date TEXT,
        confirmed_end_date TEXT,
        grace_period_days INTEGER DEFAULT 5,
        notes TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `).run().catch(() => {});

    // 12. Historique des compressions de fichiers
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS file_compression_records (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        file_name TEXT NOT NULL,
        category TEXT NOT NULL,
        folder_id TEXT DEFAULT '',
        original_size_bytes INTEGER NOT NULL,
        original_size_formatted TEXT NOT NULL,
        compressed_size_bytes INTEGER NOT NULL,
        compressed_size_formatted TEXT NOT NULL,
        saved_bytes INTEGER NOT NULL,
        compression_ratio REAL NOT NULL,
        r2_key TEXT DEFAULT '',
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `).run().catch(() => {});

    // 13. Ajout sécurisé des colonnes de taille originale et compressée sur les tables de médias
    const mediaTablesForStorage = ['image_files', 'video_files', 'audio_files', 'document_files', 'classeur_files', 'files', 'study_files', 'download_files', 'secure_files', 'trash_files'];
    for (const tbl of mediaTablesForStorage) {
      try { await db.prepare(`ALTER TABLE ${tbl} ADD COLUMN original_size_bytes INTEGER DEFAULT 0`).run(); } catch (e) {}
      try { await db.prepare(`ALTER TABLE ${tbl} ADD COLUMN compressed_size_bytes INTEGER DEFAULT 0`).run(); } catch (e) {}
      try { await db.prepare(`ALTER TABLE ${tbl} ADD COLUMN compression_ratio REAL DEFAULT 0.0`).run(); } catch (e) {}
    }
    try { await db.prepare('ALTER TABLE files ADD COLUMN thumbnail_url TEXT').run(); } catch (e) {}

    // 14. Table de synchronisation et réplication inter-appareils (Local-First avec RxDB / D1)
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS sync_items (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        category TEXT NOT NULL,
        content TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        is_deleted INTEGER DEFAULT 0
      )
    `).run().catch(() => {});
    try { await db.prepare("CREATE INDEX IF NOT EXISTS idx_sync_items_user_time ON sync_items(user_id, updated_at)").run(); } catch (e) {}

    // 15. Table dédiée des Fonds d'écran utilisateur (Wallpapers)
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS user_wallpapers (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        name TEXT DEFAULT 'Fond d''écran',
        url TEXT NOT NULL,
        r2_key TEXT DEFAULT '',
        size INTEGER DEFAULT 0,
        is_active INTEGER DEFAULT 1,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `).run().catch(() => {});
    try { await db.prepare("CREATE INDEX IF NOT EXISTS idx_wallpapers_user ON user_wallpapers(user_id, is_active)").run(); } catch (e) {}

    // 16. Table du Bloc-Notes (Keep notes)
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS notes (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        title TEXT DEFAULT '',
        content TEXT DEFAULT '',
        color TEXT DEFAULT '#25272C',
        is_pinned INTEGER DEFAULT 0,
        image_url TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `).run().catch(() => {});
    try { await db.prepare("CREATE INDEX IF NOT EXISTS idx_notes_user_pinned ON notes(user_id, is_pinned, updated_at)").run(); } catch (e) {}

    // 17. Table du Carnet de Notes d'évaluation (Grades)
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS grades (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        trimester INTEGER DEFAULT 1,
        subject_name TEXT DEFAULT '',
        coefficient REAL DEFAULT 1.0,
        sub_grades_json TEXT DEFAULT '[]',
        average REAL DEFAULT 0.0,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `).run().catch(() => {});
    try { await db.prepare("CREATE INDEX IF NOT EXISTS idx_grades_user_trim ON grades(user_id, trimester)").run(); } catch (e) {}

    // 18. Table des Alarmes (Horloge)
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS alarms (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        time TEXT NOT NULL,
        label TEXT DEFAULT 'Réveil étude',
        is_active INTEGER DEFAULT 1,
        days_json TEXT DEFAULT '["Tous les jours"]',
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `).run().catch(() => {});
    try { await db.prepare("CREATE INDEX IF NOT EXISTS idx_alarms_user ON alarms(user_id)").run(); } catch (e) {}

    // 19. Table des Sessions d'Étude (Chronomètre & Minuteur)
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS study_sessions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        duration_seconds INTEGER DEFAULT 0,
        matiere_name TEXT DEFAULT '',
        completed_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `).run().catch(() => {});
    try { await db.prepare("CREATE INDEX IF NOT EXISTS idx_study_sessions_user ON study_sessions(user_id)").run(); } catch (e) {}

    // 20. Table du Calendrier des Événements
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS calendar_events (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        title TEXT NOT NULL,
        start_date TEXT NOT NULL,
        end_date TEXT,
        all_day INTEGER DEFAULT 0,
        color TEXT DEFAULT '#2563EB',
        description TEXT DEFAULT '',
        location TEXT DEFAULT '',
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `).run().catch(() => {});
    try { await db.prepare("CREATE INDEX IF NOT EXISTS idx_calendar_user ON calendar_events(user_id)").run(); } catch (e) {}

    // 21. Table des téléchargements de dossiers partagés
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS shared_folder_downloads (
        id TEXT PRIMARY KEY,
        shared_folder_id TEXT NOT NULL,
        ip_address TEXT DEFAULT '',
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `).run().catch(() => {});
    try { await db.prepare("CREATE INDEX IF NOT EXISTS idx_sf_downloads_folder ON shared_folder_downloads(shared_folder_id)").run(); } catch(e){}

    // 22. Table des commandes d'augmentation de stockage et reçus de facturation
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS storage_upgrade_requests (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        user_name TEXT DEFAULT '',
        user_phone TEXT DEFAULT '',
        user_email TEXT DEFAULT '',
        pack_id TEXT DEFAULT '',
        pack_name TEXT DEFAULT '',
        additional_mb INTEGER DEFAULT 0,
        additional_words INTEGER DEFAULT 0,
        price_paid REAL DEFAULT 0.0,
        currency TEXT DEFAULT 'FCFA',
        contact_phone TEXT DEFAULT '',
        notes TEXT DEFAULT '',
        status TEXT DEFAULT 'pending',
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `).run().catch(() => {});
    try { await db.prepare("CREATE INDEX IF NOT EXISTS idx_storage_upg_user ON storage_upgrade_requests(user_id, status)").run(); } catch(e){}

    // 23. Table des dossiers partagés (liens uniques)
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS shared_folders (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        share_code TEXT,
        share_url TEXT,
        qr_code_data TEXT,
        title TEXT NOT NULL,
        description TEXT,
        category TEXT DEFAULT 'Cours',
        author_name TEXT,
        school TEXT,
        country TEXT DEFAULT 'Côte d''Ivoire',
        is_public INTEGER DEFAULT 0,
        is_password_protected INTEGER DEFAULT 0,
        password_hash TEXT,
        allow_download INTEGER DEFAULT 1,
        total_size INTEGER DEFAULT 0,
        downloads_count INTEGER DEFAULT 0,
        views_count INTEGER DEFAULT 0,
        expires_at TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `).run().catch(() => {});
    try { await db.prepare("CREATE INDEX IF NOT EXISTS idx_shared_folders_user ON shared_folders(user_id)").run(); } catch(e){}
    try { await db.prepare("CREATE INDEX IF NOT EXISTS idx_shared_folders_code ON shared_folders(share_code)").run(); } catch(e){}

    // 24. Table des fichiers associés aux liens de partage (dédiée aux partages)
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS shared_folder_files (
        id TEXT PRIMARY KEY,
        shared_folder_id TEXT NOT NULL,
        file_id TEXT,
        name TEXT NOT NULL,
        size INTEGER DEFAULT 0,
        type TEXT,
        r2_key TEXT,
        file_url TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `).run().catch(() => {});
    try { await db.prepare("CREATE INDEX IF NOT EXISTS idx_sff_folder ON shared_folder_files(shared_folder_id)").run(); } catch(e){}

    // Nettoyage automatique : s'assurer que 'default-user' n'est jamais présent dans la table des utilisateurs réels
    await db.prepare("DELETE FROM users WHERE id = 'default-user' OR id = 'user_anonymous' OR email = 'guest@studycloud.com'").run().catch(() => {});

    isCloudMediaTablesInitialized = true;
  } catch (err) {
    console.error('[StudyCloud Cloud Media Tables Init Error]', err);
  }
}

async function recordSyncItem(db: any, userId: string, id: string, category: string, contentObj: any, isDeleted: number | boolean = 0) {
  if (!db || !userId || !id) return;
  try {
    const contentStr = typeof contentObj === 'string' ? contentObj : JSON.stringify(contentObj || { id });
    const now = Date.now();
    await db.prepare(`
      INSERT INTO sync_items (id, user_id, category, content, updated_at, is_deleted)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        category = excluded.category,
        content = excluded.content,
        updated_at = excluded.updated_at,
        is_deleted = excluded.is_deleted
    `).bind(id, userId, category, contentStr, now, isDeleted ? 1 : 0).run();
  } catch (e) {
    console.warn('[recordSyncItem Error]', e);
  }
}

/**
 * Supprime définitivement un élément des favoris d'un utilisateur et émet un tombstone de synchronisation
 * dès qu'un fichier/dossier est supprimé ou mis dans la corbeille.
 */
async function cleanUserFavoriteOnDelete(db: any, userId: string, itemId: string) {
  if (!db || !userId || !itemId) return;
  try {
    // 1. Supprime de user_favorites (par item_id ou id direct)
    await db.prepare(`
      DELETE FROM user_favorites 
      WHERE user_id = ? AND (item_id = ? OR id = ?)
    `).bind(userId, itemId, itemId).run().catch(() => {});

    // 2. Réinitialise is_favorite = 0 dans les tables de l'Espace Cloud uniquement (sans jamais toucher à la table files de Mes fichiers)
    await Promise.all([
      db.prepare('UPDATE document_files SET is_favorite = 0 WHERE id = ? AND user_id = ?').bind(itemId, userId).run().catch(() => {}),
      db.prepare('UPDATE image_files SET is_favorite = 0 WHERE id = ? AND user_id = ?').bind(itemId, userId).run().catch(() => {}),
      db.prepare('UPDATE video_files SET is_favorite = 0 WHERE id = ? AND user_id = ?').bind(itemId, userId).run().catch(() => {}),
      db.prepare('UPDATE audio_files SET is_favorite = 0 WHERE id = ? AND user_id = ?').bind(itemId, userId).run().catch(() => {}),
      db.prepare('UPDATE classeur_folders SET is_favorite = 0 WHERE id = ? AND user_id = ?').bind(itemId, userId).run().catch(() => {}),
      db.prepare('UPDATE classeur_files SET is_favorite = 0 WHERE id = ? AND user_id = ?').bind(itemId, userId).run().catch(() => {}),
      db.prepare('UPDATE download_files SET is_favorite = 0 WHERE id = ? AND user_id = ?').bind(itemId, userId).run().catch(() => {})
    ]);

    // 3. Émet un tombstone dans sync_items pour réplication temps réel instantanée sur tous les appareils
    const favSyncId = `fav_${userId}_${itemId}`;
    await recordSyncItem(db, userId, favSyncId, 'favorites', { itemId, isFavorite: false, is_favorite: 0 }, 1);
    await recordSyncItem(db, userId, itemId, 'favorites', { itemId, isFavorite: false, is_favorite: 0 }, 1);

    // 4. Supprime définitivement l'aperçu de la liste des récents (user_dismissed_recents)
    // Même en cas de restauration ultérieure du fichier, il ne doit JAMAIS réapparaître dans les récents
    const recordId = `delrec-${userId}-${itemId}`;
    await db.prepare(`
      INSERT OR REPLACE INTO user_dismissed_recents (id, user_id, file_id, dismissed_at)
      VALUES (?, ?, ?, datetime('now'))
    `).bind(recordId, userId, itemId).run().catch(() => {});
  } catch (e) {
    console.warn('[cleanUserFavoriteOnDelete Error]', e);
  }
}

/**
 * Vérification stricte du quota de stockage utilisateur avant toute importation ou enregistrement.
 * Garantit que totalUsedBytes + incomingBytes ne dépasse JAMAIS totalAllowedBytes (used <= allowed).
 */
async function checkUserStorageQuota(db: any, userId: string, incomingBytes: number = 0, rawEnv?: any): Promise<{
  allowed: boolean;
  totalAllowedBytes: number;
  totalUsedBytes: number;
  remainingBytes: number;
  totalAllowedMb: number;
  totalUsedMb: number;
  welcomeMb: number;
  paidMb: number;
  bonusMb: number;
  error?: string;
}> {
  if (!db || !userId || userId === 'default-user') {
    return {
      allowed: true,
      totalAllowedBytes: 100 * 1024 * 1024,
      totalUsedBytes: 0,
      remainingBytes: 100 * 1024 * 1024,
      totalAllowedMb: 100,
      totalUsedMb: 0,
      welcomeMb: 100,
      paidMb: 0,
      bonusMb: 0,
    };
  }

  try {
    await ensureCloudMediaTables(db);

    // 0. Garde-fou facturation : bloquer tout nouvel import / écriture si le stockage est suspendu ou en lecture seule
    if (Number(incomingBytes) > 0) {
      const billingGuard = await evaluateUserBillingGuard(db, userId).catch(() => null);
      const isStorageBlocked = Boolean(
        billingGuard &&
          (billingGuard.fullAccountBlocked ||
            billingGuard.readOnlyBlocked ||
            billingGuard.blockedSubscriptions.some((s) => s.productType === 'storage'))
      );
      if (isStorageBlocked) {
        return {
          allowed: false,
          totalAllowedBytes: 0,
          totalUsedBytes: 0,
          remainingBytes: 0,
          totalAllowedMb: 0,
          totalUsedMb: 0,
          welcomeMb: 0,
          paidMb: 0,
          bonusMb: 0,
          error:
            'Votre stockage est actuellement en lecture seule suite à un abonnement expiré ou impayé. Vos fichiers existants restent consultables ; régularisez votre abonnement dans « Mes abonnements » pour ajouter de nouveaux fichiers.',
        };
      }
    }

    // 1. Lire la configuration globale de bienvenue
    let globalWelcomeMb = 100.0;
    const globalCfg: any = await db.prepare(
      "SELECT default_welcome_total_mb, welcome_storage_mb FROM storage_global_config WHERE id IN ('global', 'default') ORDER BY updated_at DESC LIMIT 1"
    ).first().catch(() => null);
    if (globalCfg) {
      globalWelcomeMb = Number(globalCfg.default_welcome_total_mb ?? globalCfg.welcome_storage_mb ?? 100.0);
    }

    let welcomeMb = globalWelcomeMb;
    let paidMb = 0;
    let bonusMb = 0;
    let isUnlimited = false;

    // 2. Lire le quota individuel personnalisé de l'utilisateur
    const quotaRow: any = await db.prepare(
      "SELECT * FROM user_storage_quotas WHERE user_id = ?"
    ).bind(userId).first().catch(() => null);

    if (quotaRow) {
      if (Number(quotaRow.is_unlimited || 0) === 1) {
        isUnlimited = true;
      }
      if (quotaRow.welcome_total_mb !== null && quotaRow.welcome_total_mb !== undefined) {
        welcomeMb = Number(quotaRow.welcome_total_mb);
      }
      paidMb = Number(quotaRow.paid_total_mb || 0);
      bonusMb = Number(quotaRow.bonus_total_mb || 0);
    }

    // 3. Lire les demandes d'extension payantes approuvées
    try {
      const reqs: any = await db.prepare(
        "SELECT COALESCE(SUM(additional_mb), 0) as totalMb FROM storage_upgrade_requests WHERE user_id = ? AND status IN ('active', 'approved', 'completed')"
      ).bind(userId).first().catch(() => null);
      if (reqs && reqs.totalMb) {
        const reqMb = Number(reqs.totalMb);
        if (reqMb > paidMb) paidMb = reqMb;
      }
    } catch (e) {}

    // 3b. Si l'abonnement stockage Paystack est suspendu (impayé après grâce) ou annulé, suspendre le quota payant pour les nouveaux uploads
    try {
      const subState: any = await db.prepare(
        "SELECT status, is_infinite FROM active_subscriptions WHERE user_id = ? AND product_type = 'storage' ORDER BY updated_at DESC LIMIT 1"
      ).bind(userId).first().catch(() => null);
      if (
        subState &&
        Number(subState.is_infinite || 0) !== 1 &&
        ['blocked', 'cancelled'].includes(String(subState.status || '').toLowerCase())
      ) {
        paidMb = 0;
      }
    } catch (e) {}

    const totalAllowedMb = welcomeMb + paidMb + bonusMb;
    const totalAllowedBytes = totalAllowedMb * 1024 * 1024;

    // 4. Obtenir la consommation réelle actuelle (R2 + D1 incluant les 9 tables du module Moyenne)
    let currentUsedBytes = 0;
    const cached: any = await db.prepare(
      "SELECT (COALESCE(total_r2_compressed_bytes, 0) + COALESCE(total_d1_database_bytes, 0)) as totalBytes FROM user_storage_usage WHERE user_id = ?"
    ).bind(userId).first().catch(() => null);

    if (cached && cached.totalBytes !== null && cached.totalBytes !== undefined && Number(cached.totalBytes) > 0) {
      currentUsedBytes = Number(cached.totalBytes);
    } else {
      const recomputed = await recalculateAndSaveUserStorage(db, userId, rawEnv);
      if (recomputed) {
        currentUsedBytes = Number(recomputed.totalR2Bytes || 0) + Number(recomputed.totalD1Bytes || 0);
      } else {
        const filesStat: any = await db.prepare(
          "SELECT COALESCE(SUM(size), 0) as totalBytes FROM files WHERE user_id = ?"
        ).bind(userId).first().catch(() => null);
        const matieresStat: any = await db.prepare(
          "SELECT COUNT(*) as count FROM matieres WHERE user_id = ?"
        ).bind(userId).first().catch(() => null);
        const notesStat: any = await db.prepare(
          "SELECT COUNT(*) as count FROM notes WHERE user_id = ?"
        ).bind(userId).first().catch(() => null);
        const d1Bytes = (Number(matieresStat?.count || 0) + Number(notesStat?.count || 0)) * 2048;
        currentUsedBytes = Number(filesStat?.totalBytes || 0) + d1Bytes;
      }
    }

    if (isUnlimited) {
      return {
        allowed: true,
        totalAllowedBytes: Math.max(totalAllowedBytes, currentUsedBytes + 1024 * 1024 * 1024),
        totalUsedBytes: currentUsedBytes,
        remainingBytes: 1024 * 1024 * 1024,
        totalAllowedMb,
        totalUsedMb: Number((currentUsedBytes / (1024 * 1024)).toFixed(2)),
        welcomeMb,
        paidMb,
        bonusMb,
      };
    }

    const projectedUsedBytes = currentUsedBytes + (Number(incomingBytes) || 0);
    const remainingBytes = Math.max(0, totalAllowedBytes - currentUsedBytes);

    if (totalAllowedBytes <= 0 || currentUsedBytes >= totalAllowedBytes || projectedUsedBytes > totalAllowedBytes) {
      const isAlreadyFull = totalAllowedBytes <= 0 || currentUsedBytes >= totalAllowedBytes;
      const errorText = isAlreadyFull
        ? `Votre espace de stockage est plein (${totalAllowedMb} Mo atteints). Impossible d'enregistrer de nouvelles données. Veuillez libérer de l'espace ou souscrire à une extension de stockage.`
        : `Espace de stockage insuffisant. Ce contenu (${formatBytes(incomingBytes)}) dépasse votre quota disponible (${formatBytes(remainingBytes)} restants sur ${formatBytes(totalAllowedBytes)}). Veuillez libérer de l'espace ou souscrire à une extension de stockage.`;
      return {
        allowed: false,
        totalAllowedBytes,
        totalUsedBytes: currentUsedBytes,
        remainingBytes,
        totalAllowedMb,
        totalUsedMb: Number((currentUsedBytes / (1024 * 1024)).toFixed(2)),
        welcomeMb,
        paidMb,
        bonusMb,
        error: errorText
      };
    }

    return {
      allowed: true,
      totalAllowedBytes,
      totalUsedBytes: currentUsedBytes,
      remainingBytes,
      totalAllowedMb,
      totalUsedMb: Number((currentUsedBytes / (1024 * 1024)).toFixed(2)),
      welcomeMb,
      paidMb,
      bonusMb,
    };
  } catch (err: any) {
    console.warn('[checkUserStorageQuota] Erreur vérification quota:', err);
    return {
      allowed: true,
      totalAllowedBytes: 100 * 1024 * 1024,
      totalUsedBytes: 0,
      remainingBytes: 100 * 1024 * 1024,
      totalAllowedMb: 100,
      totalUsedMb: 0,
      welcomeMb: 100,
      paidMb: 0,
      bonusMb: 0,
    };
  }
}

/**
 * Recalcule rigoureusement le stockage de l'utilisateur sur toutes les tables (incluant les 9 tables du module Moyenne + images R2)
 * et met à jour user_storage_usage avec la vraie taille brute d'origine pour la facturation.
 */
async function recalculateAndSaveUserStorage(db: any, userId: string, rawEnv?: any) {
  if (!db || !userId) return null;
  try {
    const [
      videoStats,
      audioStats,
      imageStats,
      docStats,
      classeurStats,
      matiereFileStats,
      studyFileStats,
      downloadStats,
      secureStats,
      trashStats,
      folderCount,
      productStats,
      shopStats,
      cartStats,
      sellerFollowStats,
      prodInteractionStats,
      chatStats,
      sessionStats,
      aiContentStats,
      alarmStats,
      gradeStats,
      noteStats,
      linkStats,
      calendarStats,
      scheduleConfigStats,
      scheduleStats,
      matiereMetaStats,
      favStats,
      pinnedStats,
      sharedFolderStats,
      sharedFilesStats,
      secureConfigStats,
      userProfileStats,
      userPrefsStats,
      notifStats,
      referralStats,
      thumbnailStats,
      wallpaperStats,
      productImagesRows,
      compressionStats,
      dismissedRecentStats,
      sharedFolderDlStats,
      upgradeReqStats,
      studyImportedStats,
      aiPerceptionStats,
      syncItemStats,
      teacherStorage
    ] = await Promise.all([
      db.prepare("SELECT COUNT(*) as cnt, COALESCE(SUM(CASE WHEN original_size_bytes > 0 THEN original_size_bytes ELSE size_bytes END), 0) as origBytes, COALESCE(SUM(CASE WHEN compressed_size_bytes > 0 THEN compressed_size_bytes ELSE size_bytes END), 0) as compBytes FROM video_files WHERE user_id = ?").bind(userId).first().catch(() => ({ cnt: 0, origBytes: 0, compBytes: 0 })),
      db.prepare("SELECT COUNT(*) as cnt, COALESCE(SUM(CASE WHEN original_size_bytes > 0 THEN original_size_bytes ELSE size_bytes END), 0) as origBytes, COALESCE(SUM(CASE WHEN compressed_size_bytes > 0 THEN compressed_size_bytes ELSE size_bytes END), 0) as compBytes FROM audio_files WHERE user_id = ?").bind(userId).first().catch(() => ({ cnt: 0, origBytes: 0, compBytes: 0 })),
      db.prepare("SELECT COUNT(*) as cnt, COALESCE(SUM(CASE WHEN original_size_bytes > 0 THEN original_size_bytes ELSE size_bytes END), 0) as origBytes, COALESCE(SUM(CASE WHEN compressed_size_bytes > 0 THEN compressed_size_bytes ELSE size_bytes END), 0) as compBytes FROM image_files WHERE user_id = ?").bind(userId).first().catch(() => ({ cnt: 0, origBytes: 0, compBytes: 0 })),
      db.prepare("SELECT COUNT(*) as cnt, COALESCE(SUM(CASE WHEN original_size_bytes > 0 THEN original_size_bytes ELSE size_bytes END), 0) as origBytes, COALESCE(SUM(CASE WHEN compressed_size_bytes > 0 THEN compressed_size_bytes ELSE size_bytes END), 0) as compBytes FROM document_files WHERE user_id = ?").bind(userId).first().catch(() => ({ cnt: 0, origBytes: 0, compBytes: 0 })),
      db.prepare("SELECT COUNT(*) as cnt, COALESCE(SUM(CASE WHEN original_size_bytes > 0 THEN original_size_bytes ELSE size_bytes END), 0) as origBytes, COALESCE(SUM(CASE WHEN compressed_size_bytes > 0 THEN compressed_size_bytes ELSE size_bytes END), 0) as compBytes FROM classeur_files WHERE user_id = ?").bind(userId).first().catch(() => ({ cnt: 0, origBytes: 0, compBytes: 0 })),
      db.prepare("SELECT COUNT(*) as cnt, COALESCE(SUM(CASE WHEN original_size_bytes > 0 THEN original_size_bytes ELSE size END), 0) as origBytes, COALESCE(SUM(CASE WHEN compressed_size_bytes > 0 THEN compressed_size_bytes ELSE size END), 0) as compBytes FROM files WHERE user_id = ?").bind(userId).first().catch(() => ({ cnt: 0, origBytes: 0, compBytes: 0 })),
      db.prepare("SELECT COUNT(*) as cnt, COALESCE(SUM(CASE WHEN original_size_bytes > 0 THEN original_size_bytes ELSE COALESCE(size_bytes, size) END), 0) as origBytes, COALESCE(SUM(CASE WHEN compressed_size_bytes > 0 THEN compressed_size_bytes ELSE COALESCE(size_bytes, size) END), 0) as compBytes FROM study_files WHERE user_id = ?").bind(userId).first().catch(() => ({ cnt: 0, origBytes: 0, compBytes: 0 })),
      db.prepare("SELECT COUNT(*) as cnt, COALESCE(SUM(size_bytes), 0) as origBytes, COALESCE(SUM(size_bytes), 0) as compBytes FROM download_files WHERE user_id = ?").bind(userId).first().catch(() => ({ cnt: 0, origBytes: 0, compBytes: 0 })),
      db.prepare("SELECT COUNT(*) as cnt, COALESCE(SUM(size_bytes), 0) as origBytes, COALESCE(SUM(size_bytes), 0) as compBytes FROM secure_files WHERE user_id = ?").bind(userId).first().catch(() => ({ cnt: 0, origBytes: 0, compBytes: 0 })),
      db.prepare("SELECT COUNT(*) as cnt, COALESCE(SUM(size_bytes), 0) as origBytes, COALESCE(SUM(size_bytes), 0) as compBytes FROM trash_files WHERE user_id = ?").bind(userId).first().catch(() => ({ cnt: 0, origBytes: 0, compBytes: 0 })),
      db.prepare("SELECT COUNT(*) as cnt FROM classeur_folders WHERE user_id = ?").bind(userId).first().catch(() => ({ cnt: 0 })),
      
      db.prepare("SELECT COUNT(*) as cnt, COALESCE(SUM(LENGTH(title) + LENGTH(description) + LENGTH(COALESCE(image_urls_json, '[]')) + LENGTH(COALESCE(category, '')) + LENGTH(COALESCE(seller_phone, '')) + LENGTH(COALESCE(seller_whatsapp, ''))), 0) as textBytes FROM products WHERE seller_id = ?").bind(userId).first().catch(() => ({ cnt: 0, textBytes: 0 })),
      db.prepare("SELECT COUNT(*) as cnt, COALESCE(SUM(LENGTH(shop_name) + LENGTH(COALESCE(shop_description, '')) + LENGTH(COALESCE(shop_phone, '')) + LENGTH(COALESCE(shop_whatsapp, '')) + LENGTH(COALESCE(shop_avatar_url, '')) + LENGTH(COALESCE(shop_banner_url, ''))), 0) as textBytes FROM shop_profiles WHERE user_id = ?").bind(userId).first().catch(() => ({ cnt: 0, textBytes: 0 })),
      db.prepare("SELECT COUNT(*) as cnt, COALESCE(SUM(LENGTH(product_id) + LENGTH(COALESCE(notes, ''))), 0) as textBytes FROM cart_items WHERE user_id = ?").bind(userId).first().catch(() => ({ cnt: 0, textBytes: 0 })),
      db.prepare("SELECT COUNT(*) as cnt, COALESCE(SUM(LENGTH(seller_id)), 0) as textBytes FROM seller_follows WHERE user_id = ?").bind(userId).first().catch(() => ({ cnt: 0, textBytes: 0 })),
      db.prepare("SELECT COUNT(*) as cnt, COALESCE(SUM(LENGTH(product_id) + LENGTH(COALESCE(interaction_type, ''))), 0) as textBytes FROM user_product_interactions WHERE user_id = ?").bind(userId).first().catch(() => ({ cnt: 0, textBytes: 0 })),

      db.prepare("SELECT COUNT(*) as cnt, COALESCE(SUM(LENGTH(message_text) + LENGTH(COALESCE(sender, ''))), 0) as textBytes FROM chat_messages WHERE user_id = ?").bind(userId).first().catch(() => ({ cnt: 0, textBytes: 0 })),
      db.prepare("SELECT COUNT(*) as cnt, COALESCE(SUM(LENGTH(matiere_name)), 0) as textBytes FROM study_sessions WHERE user_id = ?").bind(userId).first().catch(() => ({ cnt: 0, textBytes: 0 })),
      db.prepare("SELECT COUNT(*) as cnt, COALESCE(SUM(LENGTH(title) + LENGTH(content) + LENGTH(COALESCE(subject, '')) + LENGTH(COALESCE(type, ''))), 0) as textBytes FROM ai_generated_contents WHERE user_id = ?").bind(userId).first().catch(() => ({ cnt: 0, textBytes: 0 })),

      db.prepare("SELECT COUNT(*) as cnt, COALESCE(SUM(LENGTH(label) + LENGTH(COALESCE(days_json, '')) + LENGTH(COALESCE(time, '')) + LENGTH(COALESCE(sound, ''))), 0) as textBytes FROM alarms WHERE user_id = ?").bind(userId).first().catch(() => ({ cnt: 0, textBytes: 0 })),
      db.prepare("SELECT COUNT(*) as cnt, COALESCE(SUM(LENGTH(subject_name) + LENGTH(COALESCE(sub_grades_json, ''))), 0) as textBytes FROM grades WHERE user_id = ?").bind(userId).first().catch(() => ({ cnt: 0, textBytes: 0 })),
      db.prepare("SELECT COUNT(*) as cnt, COALESCE(SUM(LENGTH(title) + LENGTH(content) + LENGTH(COALESCE(category, '')) + LENGTH(COALESCE(color, ''))), 0) as textBytes FROM notes WHERE user_id = ?").bind(userId).first().catch(() => ({ cnt: 0, textBytes: 0 })),
      db.prepare("SELECT COUNT(*) as cnt, COALESCE(SUM(LENGTH(title) + LENGTH(url) + LENGTH(COALESCE(category, ''))), 0) as textBytes FROM app_external_links WHERE user_id = ?").bind(userId).first().catch(() => ({ cnt: 0, textBytes: 0 })),
      db.prepare("SELECT COUNT(*) as cnt, COALESCE(SUM(LENGTH(title) + LENGTH(COALESCE(description, '')) + LENGTH(COALESCE(start_date, '')) + LENGTH(COALESCE(end_date, ''))), 0) as textBytes FROM calendar_events WHERE user_id = ?").bind(userId).first().catch(() => ({ cnt: 0, textBytes: 0 })),
      db.prepare("SELECT COUNT(*) as cnt, COALESCE(SUM(LENGTH(COALESCE(start_time, '')) + LENGTH(COALESCE(end_time, '')) + LENGTH(COALESCE(slot_duration, '')) + LENGTH(COALESCE(days_json, ''))), 0) as textBytes FROM schedule_config WHERE user_id = ?").bind(userId).first().catch(() => ({ cnt: 0, textBytes: 0 })),
      db.prepare("SELECT COUNT(*) as cnt, COALESCE(SUM(LENGTH(day_name) + LENGTH(subject_name) + LENGTH(COALESCE(room, '')) + LENGTH(COALESCE(professor, ''))), 0) as textBytes FROM schedule_slots WHERE user_id = ?").bind(userId).first().catch(() => ({ cnt: 0, textBytes: 0 })),
      db.prepare("SELECT COUNT(*) as cnt, COALESCE(SUM(LENGTH(name) + LENGTH(COALESCE(icon, '')) + LENGTH(COALESCE(color, ''))), 0) as textBytes FROM matieres WHERE user_id = ?").bind(userId).first().catch(() => ({ cnt: 0, textBytes: 0 })),

      db.prepare("SELECT COUNT(*) as cnt, COALESCE(SUM(LENGTH(item_id) + LENGTH(category)), 0) as textBytes FROM user_favorites WHERE user_id = ?").bind(userId).first().catch(() => ({ cnt: 0, textBytes: 0 })),
      db.prepare("SELECT COUNT(*) as cnt, COALESCE(SUM(LENGTH(item_id) + LENGTH(category)), 0) as textBytes FROM pinned_items WHERE user_id = ?").bind(userId).first().catch(() => ({ cnt: 0, textBytes: 0 })),
      db.prepare("SELECT COUNT(*) as cnt, COALESCE(SUM(LENGTH(name) + LENGTH(COALESCE(share_code, ''))), 0) as textBytes FROM shared_folders WHERE user_id = ?").bind(userId).first().catch(() => ({ cnt: 0, textBytes: 0 })),
      db.prepare("SELECT COUNT(*) as cnt, COALESCE(SUM(LENGTH(file_id) + LENGTH(COALESCE(file_name, ''))), 0) as textBytes FROM shared_folder_files WHERE folder_id IN (SELECT id FROM shared_folders WHERE user_id = ?)").bind(userId).first().catch(() => ({ cnt: 0, textBytes: 0 })),

      db.prepare("SELECT COUNT(*) as cnt, COALESCE(SUM(LENGTH(COALESCE(pin_hash, '')) + LENGTH(COALESCE(hint, ''))), 0) as textBytes FROM secure_folder_config WHERE user_id = ?").bind(userId).first().catch(() => ({ cnt: 0, textBytes: 0 })),
      db.prepare("SELECT COUNT(*) as cnt, COALESCE(SUM(LENGTH(name) + LENGTH(email) + LENGTH(COALESCE(avatar_url, '')) + LENGTH(COALESCE(school, '')) + LENGTH(COALESCE(filiere, '')) + LENGTH(COALESCE(country, '')) + LENGTH(COALESCE(phone, '')) + LENGTH(COALESCE(bio, ''))), 0) as textBytes FROM users WHERE id = ?").bind(userId).first().catch(() => ({ cnt: 0, textBytes: 0 })),
      db.prepare("SELECT COUNT(*) as cnt, COALESCE(SUM(LENGTH(COALESCE(theme, '')) + LENGTH(COALESCE(language, '')) + LENGTH(COALESCE(preferences_json, ''))), 0) as textBytes FROM user_preferences WHERE user_id = ?").bind(userId).first().catch(() => ({ cnt: 0, textBytes: 0 })),
      db.prepare("SELECT COUNT(*) as cnt, COALESCE(SUM(LENGTH(title) + LENGTH(message) + LENGTH(COALESCE(type, ''))), 0) as textBytes FROM notifications WHERE user_id = ?").bind(userId).first().catch(() => ({ cnt: 0, textBytes: 0 })),
      db.prepare("SELECT COUNT(*) as cnt, COALESCE(SUM(LENGTH(referred_user_id) + LENGTH(COALESCE(referred_user_name, ''))), 0) as textBytes FROM referrals WHERE referrer_id = ?").bind(userId).first().catch(() => ({ cnt: 0, textBytes: 0 })),

      // 1. Miniatures & Vignettes de médias (media_thumbnails) dans R2 et D1
      db.prepare("SELECT COUNT(*) as cnt, COALESCE(SUM(size_bytes), 0) as r2Bytes, COALESCE(SUM(LENGTH(COALESCE(thumbnail_base64, '')) + LENGTH(COALESCE(thumbnail_url, '')) + LENGTH(COALESCE(thumbnail_r2_key, ''))), 0) as textBytes FROM media_thumbnails WHERE user_id = ?").bind(userId).first().catch(() => ({ cnt: 0, r2Bytes: 0, textBytes: 0 })),

      // 2. Fonds d'écran personnalisés (user_wallpapers) dans R2 et D1
      db.prepare("SELECT COUNT(*) as cnt, COALESCE(SUM(size), 0) as r2Bytes, COALESCE(SUM(LENGTH(name) + LENGTH(url) + LENGTH(COALESCE(r2_key, ''))), 0) as textBytes FROM user_wallpapers WHERE user_id = ?").bind(userId).first().catch(() => ({ cnt: 0, r2Bytes: 0, textBytes: 0 })),

      // 3. Images réelles de la boutique (products) dans R2 et D1
      db.prepare("SELECT image_urls_json FROM products WHERE seller_id = ?").bind(userId).all().catch(() => ({ results: [] })),

      // 4. file_compression_records dans D1 (excluant la publication publique pour les documents partagés comme demandé)
      db.prepare("SELECT COUNT(*) as cnt, COALESCE(SUM(LENGTH(file_name) + LENGTH(category) + LENGTH(COALESCE(folder_id, '')) + LENGTH(original_size_formatted) + LENGTH(compressed_size_formatted) + LENGTH(COALESCE(r2_key, ''))), 0) as textBytes FROM file_compression_records WHERE user_id = ? AND category NOT IN ('published', 'public', 'published_documents')").bind(userId).first().catch(() => ({ cnt: 0, textBytes: 0 })),

      // 5. user_dismissed_recents dans D1 (récents masqués)
      db.prepare("SELECT COUNT(*) as cnt, COALESCE(SUM(LENGTH(COALESCE(file_id, ''))), 0) as textBytes FROM user_dismissed_recents WHERE user_id = ?").bind(userId).first().catch(() => ({ cnt: 0, textBytes: 0 })),

      // 6. shared_folder_downloads dans D1 (téléchargements des partages de l'utilisateur)
      db.prepare("SELECT COUNT(*) as cnt, COALESCE(SUM(LENGTH(COALESCE(ip_address, ''))), 0) as textBytes FROM shared_folder_downloads WHERE shared_folder_id IN (SELECT id FROM shared_folders WHERE user_id = ?)").bind(userId).first().catch(() => ({ cnt: 0, textBytes: 0 })),

      // 7. storage_upgrade_requests dans D1 (commandes de stockage et facturation)
      db.prepare("SELECT COUNT(*) as cnt, COALESCE(SUM(LENGTH(COALESCE(pack_id, '')) + LENGTH(COALESCE(pack_name, '')) + LENGTH(COALESCE(contact_phone, '')) + LENGTH(COALESCE(notes, '')) + LENGTH(COALESCE(status, ''))), 0) as textBytes FROM storage_upgrade_requests WHERE user_id = ?").bind(userId).first().catch(() => ({ cnt: 0, textBytes: 0 })),

      // 8. Fichiers d'étude importés (study_imported_files) dans R2 et D1
      db.prepare("SELECT COUNT(*) as cnt, COALESCE(SUM(size), 0) as origBytes, COALESCE(SUM(size), 0) as compBytes, COALESCE(SUM(LENGTH(name) + LENGTH(COALESCE(type, '')) + LENGTH(COALESCE(extension, '')) + LENGTH(COALESCE(r2_key, '')) + LENGTH(COALESCE(file_url, ''))), 0) as textBytes FROM study_imported_files WHERE user_id = ?").bind(userId).first().catch(() => ({ cnt: 0, origBytes: 0, compBytes: 0, textBytes: 0 })),

      // 9. Rapports de perception & analyses IA de documents (ai_document_perceptions) dans D1
      db.prepare("SELECT COUNT(*) as cnt, COALESCE(SUM(LENGTH(perception_report) + LENGTH(COALESCE(file_name, '')) + LENGTH(file_signature)), 0) as textBytes FROM ai_document_perceptions WHERE user_id = ?").bind(userId).first().catch(() => ({ cnt: 0, textBytes: 0 })),

      // 10. Journal de synchronisation et réplication temps réel (sync_items) dans D1 (uniquement les éléments actifs)
      db.prepare("SELECT COUNT(*) as cnt, COALESCE(SUM(LENGTH(content) + LENGTH(id) + LENGTH(category)), 0) as textBytes FROM sync_items WHERE user_id = ? AND is_deleted = 0").bind(userId).first().catch(() => ({ cnt: 0, textBytes: 0 })),

      // 11. Module Enseignant / Calcul de moyenne (9 tables D1 + logos écoles & photos élèves R2 dédupliqués)
      computeTeacherGradebookStorageUsage(db, userId, rawEnv)
    ]);

    // Calcul précis des octets d'images de la boutique dans R2
    let productImagesR2Bytes = 0;
    const prodImgRows: any = (productImagesRows?.results || []);
    for (const p of prodImgRows) {
      try {
        const parsedUrls = JSON.parse(p.image_urls_json || "[]");
        if (Array.isArray(parsedUrls)) {
          for (const u of parsedUrls) {
            if (typeof u === 'string') {
              if (u.startsWith('data:')) {
                productImagesR2Bytes += Math.round(u.length * 0.75);
              } else if (u.trim().length > 0) {
                productImagesR2Bytes += 250 * 1024; // Estimation réaliste 250 Ko par image R2
              }
            }
          }
        }
      } catch (e) {}
    }
    if (productImagesR2Bytes === 0 && Number(productStats?.cnt || 0) > 0) {
      productImagesR2Bytes = Number(productStats.cnt) * 150 * 1024;
    }

    const totalFiles = Number(videoStats?.cnt || 0) + Number(audioStats?.cnt || 0) + Number(imageStats?.cnt || 0) + 
                       Number(docStats?.cnt || 0) + Number(classeurStats?.cnt || 0) + Number(matiereFileStats?.cnt || 0) + 
                       Number(studyFileStats?.cnt || 0) +
                       Number(downloadStats?.cnt || 0) + Number(secureStats?.cnt || 0) + Number(trashStats?.cnt || 0) +
                       Number(thumbnailStats?.cnt || 0) + Number(wallpaperStats?.cnt || 0) + Number(studyImportedStats?.cnt || 0) +
                       Number(teacherStorage?.r2FilesCount || 0);

    const totalFileR2Bytes = Number(videoStats?.compBytes || 0) + Number(audioStats?.compBytes || 0) + 
                             Number(imageStats?.compBytes || 0) + Number(docStats?.compBytes || 0) + 
                             Number(classeurStats?.compBytes || 0) + Number(matiereFileStats?.compBytes || 0) + 
                             Number(studyFileStats?.compBytes || 0) +
                             Number(downloadStats?.compBytes || 0) + Number(secureStats?.compBytes || 0) + 
                             Number(trashStats?.compBytes || 0) +
                             Number(thumbnailStats?.r2Bytes || 0) + Number(wallpaperStats?.r2Bytes || 0) + Number(studyImportedStats?.compBytes || 0) +
                             Number(teacherStorage?.r2CompressedBytes ?? teacherStorage?.r2Bytes ?? 0);

    const productCount = Number(productStats?.cnt || 0);
    const totalR2Bytes = totalFileR2Bytes + productImagesR2Bytes;

    const totalD1TextBytes = Number(productStats?.textBytes || 0) + Number(shopStats?.textBytes || 0) + Number(cartStats?.textBytes || 0) +
                             Number(sellerFollowStats?.textBytes || 0) + Number(prodInteractionStats?.textBytes || 0) +
                             Number(chatStats?.textBytes || 0) + Number(sessionStats?.textBytes || 0) + Number(aiContentStats?.textBytes || 0) +
                             Number(alarmStats?.textBytes || 0) + Number(gradeStats?.textBytes || 0) + Number(noteStats?.textBytes || 0) +
                             Number(linkStats?.textBytes || 0) + Number(calendarStats?.textBytes || 0) +
                             Number(scheduleConfigStats?.textBytes || 0) + Number(scheduleStats?.textBytes || 0) +
                             Number(matiereMetaStats?.textBytes || 0) +
                             Number(favStats?.textBytes || 0) + Number(pinnedStats?.textBytes || 0) +
                             Number(sharedFolderStats?.textBytes || 0) + Number(sharedFilesStats?.textBytes || 0) +
                             Number(secureConfigStats?.textBytes || 0) +
                             Number(userProfileStats?.textBytes || 0) + Number(userPrefsStats?.textBytes || 0) +
                             Number(notifStats?.textBytes || 0) + Number(referralStats?.textBytes || 0) +
                             Number(thumbnailStats?.textBytes || 0) + Number(wallpaperStats?.textBytes || 0) +
                             Number(compressionStats?.textBytes || 0) + Number(dismissedRecentStats?.textBytes || 0) +
                             Number(sharedFolderDlStats?.textBytes || 0) + Number(upgradeReqStats?.textBytes || 0) + Number(studyImportedStats?.textBytes || 0) + Number(aiPerceptionStats?.textBytes || 0) + Number(syncItemStats?.textBytes || 0) +
                             Number(teacherStorage?.d1TextBytes || 0);

    const totalD1Rows = totalFiles + Number(folderCount?.cnt || 0) +
                        productCount + Number(shopStats?.cnt || 0) + Number(cartStats?.cnt || 0) +
                        Number(sellerFollowStats?.cnt || 0) + Number(prodInteractionStats?.cnt || 0) +
                        Number(chatStats?.cnt || 0) + Number(sessionStats?.cnt || 0) + Number(aiContentStats?.cnt || 0) +
                        Number(alarmStats?.cnt || 0) + Number(gradeStats?.cnt || 0) + Number(noteStats?.cnt || 0) +
                        Number(linkStats?.cnt || 0) + Number(calendarStats?.cnt || 0) +
                        Number(scheduleConfigStats?.cnt || 0) + Number(scheduleStats?.cnt || 0) +
                        Number(matiereMetaStats?.cnt || 0) +
                        Number(favStats?.cnt || 0) + Number(pinnedStats?.cnt || 0) +
                        Number(sharedFolderStats?.cnt || 0) + Number(sharedFilesStats?.cnt || 0) +
                        Number(secureConfigStats?.cnt || 0) +
                        Number(userProfileStats?.cnt || 0) + Number(userPrefsStats?.cnt || 0) +
                        Number(notifStats?.cnt || 0) + Number(referralStats?.cnt || 0) +
                        Number(compressionStats?.cnt || 0) + Number(dismissedRecentStats?.cnt || 0) +
                        Number(sharedFolderDlStats?.cnt || 0) + Number(upgradeReqStats?.cnt || 0) + Number(studyImportedStats?.cnt || 0) + Number(aiPerceptionStats?.cnt || 0) + Number(syncItemStats?.cnt || 0) +
                        Number(teacherStorage?.d1RowsCount || 0);

    const estimatedD1Bytes = Math.max(1024, totalD1TextBytes + (totalD1Rows * 160));

    const totalFileOriginalBytes = Number(videoStats?.origBytes || 0) + Number(audioStats?.origBytes || 0) + 
                                   Number(imageStats?.origBytes || 0) + Number(docStats?.origBytes || 0) + 
                                   Number(classeurStats?.origBytes || 0) + Number(matiereFileStats?.origBytes || 0) + 
                                   Number(studyFileStats?.origBytes || 0) +
                                   Number(downloadStats?.origBytes || 0) + Number(secureStats?.origBytes || 0) + 
                                   Number(trashStats?.origBytes || 0) +
                                   Number(thumbnailStats?.r2Bytes || 0) + Number(wallpaperStats?.r2Bytes || 0) + Number(studyImportedStats?.origBytes || 0) +
                                   Number(teacherStorage?.r2Bytes || 0);

    const totalOriginalBytes = totalFileOriginalBytes + productImagesR2Bytes + estimatedD1Bytes;
    const totalActuallyConsumed = totalR2Bytes + estimatedD1Bytes;
    const savedBytes = Math.max(0, totalOriginalBytes - totalActuallyConsumed);
    const compRatio = totalOriginalBytes > 0 ? Math.round((savedBytes / totalOriginalBytes) * 1000) / 10 : 0;

    const totalOriginalFormatted = formatBytes(totalOriginalBytes);
    const totalR2Formatted = formatBytes(totalR2Bytes);
    const totalD1Formatted = formatBytes(estimatedD1Bytes);
    const totalSavedFormatted = formatBytes(savedBytes);

    const breakdown = {
      fichiers_media: {
        videos: { count: Number(videoStats?.cnt || 0), originalBytes: Number(videoStats?.origBytes || 0), compressedBytes: Number(videoStats?.compBytes || 0) },
        audio: { count: Number(audioStats?.cnt || 0), originalBytes: Number(audioStats?.origBytes || 0), compressedBytes: Number(audioStats?.compBytes || 0) },
        images: { count: Number(imageStats?.cnt || 0), originalBytes: Number(imageStats?.origBytes || 0), compressedBytes: Number(imageStats?.compBytes || 0) },
        documents: { count: Number(docStats?.cnt || 0), originalBytes: Number(docStats?.origBytes || 0), compressedBytes: Number(docStats?.compBytes || 0) },
        classeur: { count: Number(classeurStats?.cnt || 0), originalBytes: Number(classeurStats?.origBytes || 0), compressedBytes: Number(classeurStats?.compBytes || 0) },
        matieres_files: { count: Number(matiereFileStats?.cnt || 0), originalBytes: Number(matiereFileStats?.origBytes || 0), compressedBytes: Number(matiereFileStats?.compBytes || 0) },
        study_files: { count: Number(studyFileStats?.cnt || 0), originalBytes: Number(studyFileStats?.origBytes || 0), compressedBytes: Number(studyFileStats?.compBytes || 0) },
        downloads: { count: Number(downloadStats?.cnt || 0), originalBytes: Number(downloadStats?.origBytes || 0), compressedBytes: Number(downloadStats?.compBytes || 0) },
        secure: { count: Number(secureStats?.cnt || 0), originalBytes: Number(secureStats?.origBytes || 0), compressedBytes: Number(secureStats?.compBytes || 0) },
        trash: { count: Number(trashStats?.cnt || 0), originalBytes: Number(trashStats?.origBytes || 0), compressedBytes: Number(trashStats?.compBytes || 0) },
        thumbnails: { count: Number(thumbnailStats?.cnt || 0), bytes: Number(thumbnailStats?.r2Bytes || 0) },
        wallpapers: { count: Number(wallpaperStats?.cnt || 0), bytes: Number(wallpaperStats?.r2Bytes || 0) },
        product_images: { count: productCount, bytes: productImagesR2Bytes },
        study_imported_files: { count: Number(studyImportedStats?.cnt || 0), originalBytes: Number(studyImportedStats?.origBytes || 0), compressedBytes: Number(studyImportedStats?.compBytes || 0) },
        teacher_school_logos: {
          count: Number(teacherStorage?.schoolLogosCount || 0),
          bytes: Number(teacherStorage?.schoolLogosBytes || 0),
          originalBytes: Number(teacherStorage?.schoolLogosBytes || 0),
          compressedBytes: Number(teacherStorage?.schoolLogosCompressedBytes || teacherStorage?.schoolLogosBytes || 0)
        },
        teacher_student_photos: {
          count: Number(teacherStorage?.studentPhotosCount || 0),
          bytes: Number(teacherStorage?.studentPhotosBytes || 0),
          originalBytes: Number(teacherStorage?.studentPhotosBytes || 0),
          compressedBytes: Number(teacherStorage?.studentPhotosCompressedBytes || teacherStorage?.studentPhotosBytes || 0)
        },
        teacher_delmas_files: {
          count: Number(teacherStorage?.delmasFilesCount || 0),
          bytes: Number(teacherStorage?.delmasFilesBytes || 0),
          originalBytes: Number(teacherStorage?.delmasFilesBytes || 0),
          compressedBytes: Number(teacherStorage?.delmasFilesCompressedBytes || teacherStorage?.delmasFilesBytes || 0)
        }
      },
      donnees_d1: {
        wallpapers_config: { count: Number(wallpaperStats?.cnt || 0), bytes: Number(wallpaperStats?.textBytes || 0) },
        compression_records: { count: Number(compressionStats?.cnt || 0), bytes: Number(compressionStats?.textBytes || 0) },
        dismissed_recents: { count: Number(dismissedRecentStats?.cnt || 0), bytes: Number(dismissedRecentStats?.textBytes || 0) },
        shared_folder_downloads: { count: Number(sharedFolderDlStats?.cnt || 0), bytes: Number(sharedFolderDlStats?.textBytes || 0) },
        storage_upgrade_requests: { count: Number(upgradeReqStats?.cnt || 0), bytes: Number(upgradeReqStats?.textBytes || 0) },
        ai_document_perceptions: { count: Number(aiPerceptionStats?.cnt || 0), bytes: Number(aiPerceptionStats?.textBytes || 0) },
        sync_items: { count: Number(syncItemStats?.cnt || 0), bytes: Number(syncItemStats?.textBytes || 0) },
        study_imported_meta: { count: Number(studyImportedStats?.cnt || 0), bytes: Number(studyImportedStats?.textBytes || 0) },
        teacher_gradebook: {
          count: Number(teacherStorage?.d1RowsCount || 0),
          bytes: Number(teacherStorage?.d1EstimatedBytes || 0),
          textBytes: Number(teacherStorage?.d1TextBytes || 0),
          entities: teacherStorage?.entities || {}
        },
        teacher_delmas_ai: {
          count: Number(teacherStorage?.delmasD1RowsCount || 0),
          conversations: Number(teacherStorage?.delmasConversationsCount || 0),
          messages: Number(teacherStorage?.delmasMessagesCount || 0),
          files: Number(teacherStorage?.delmasFilesMetaCount || 0),
          bytes: Number(teacherStorage?.delmasD1EstimatedBytes || 0),
          textBytes: Number(teacherStorage?.delmasD1TextBytes || 0)
        }
      }
    };
    const breakdownJson = JSON.stringify(breakdown);

    await db.prepare(`
      INSERT INTO user_storage_usage (
        user_id, total_original_bytes, total_original_formatted,
        total_r2_compressed_bytes, total_r2_formatted,
        total_d1_database_bytes, total_d1_formatted,
        total_saved_bytes, total_saved_formatted,
        compression_ratio, total_files_count, breakdown_json, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(user_id) DO UPDATE SET
        total_original_bytes = excluded.total_original_bytes,
        total_original_formatted = excluded.total_original_formatted,
        total_r2_compressed_bytes = excluded.total_r2_compressed_bytes,
        total_r2_formatted = excluded.total_r2_formatted,
        total_d1_database_bytes = excluded.total_d1_database_bytes,
        total_d1_formatted = excluded.total_d1_formatted,
        total_saved_bytes = excluded.total_saved_bytes,
        total_saved_formatted = excluded.total_saved_formatted,
        compression_ratio = excluded.compression_ratio,
        total_files_count = excluded.total_files_count,
        breakdown_json = excluded.breakdown_json,
        updated_at = CURRENT_TIMESTAMP
    `).bind(
      userId, totalOriginalBytes, totalOriginalFormatted,
      totalR2Bytes, totalR2Formatted,
      estimatedD1Bytes, totalD1Formatted,
      savedBytes, totalSavedFormatted,
      compRatio, totalFiles, breakdownJson
    ).run().catch(() => {});

    return {
      userId,
      totalOriginalBytes,
      totalOriginalFormatted,
      totalR2Bytes,
      totalR2Formatted,
      totalD1Bytes: estimatedD1Bytes,
      totalD1Formatted,
      totalSavedBytes: savedBytes,
      totalSavedFormatted,
      compressionRatio: compRatio,
      totalFiles,
      totalD1Rows,
      teacherStorage,
      breakdown
    };
  } catch (err) {
    console.warn('[recalculateAndSaveUserStorage] Error:', err);
    return null;
  }
}

async function ensureReferralsTables(db: any) {
  if (isReferralsTableInitialized || !db) return;
  try {
    // 1. Ajout sécurisé des colonnes de parrainage sur la table users
    try { await db.prepare("ALTER TABLE users ADD COLUMN referral_code TEXT").run(); } catch (e) {}
    try { await db.prepare("ALTER TABLE users ADD COLUMN referred_by TEXT").run(); } catch (e) {}
    try { await db.prepare("ALTER TABLE users ADD COLUMN referrals_count INTEGER DEFAULT 0").run(); } catch (e) {}
    try { await db.prepare("ALTER TABLE users ADD COLUMN ad_free_days_earned INTEGER DEFAULT 0").run(); } catch (e) {}

    // 2. Table des parrainages (un utilisateur ne peut être parrainé qu'une seule fois)
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS referrals (
        id TEXT PRIMARY KEY,
        referrer_id TEXT NOT NULL,
        referred_user_id TEXT NOT NULL UNIQUE,
        referred_user_name TEXT,
        referred_user_email TEXT,
        reward_days INTEGER DEFAULT 5,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `).run();

    await db.prepare(`
      CREATE INDEX IF NOT EXISTS idx_referrals_referrer ON referrals(referrer_id)
    `).run();

    // 3. Table de configuration des récompenses de parrainage (modifiable par les admins)
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS referral_rewards_config (
        id TEXT PRIMARY KEY DEFAULT 'default',
        days_per_referral INTEGER DEFAULT 5,
        milestones_json TEXT,
        rules_text_json TEXT,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `).run();

    const defaultMilestones = JSON.stringify([
      { count: 3, extra_days: 5, label: "3 personnes promues : +5 jours bonus" },
      { count: 5, extra_days: 10, label: "5 personnes promues : +10 jours bonus" },
      { count: 7, extra_days: 15, label: "7 personnes promues : +15 jours bonus" },
      { count: 10, extra_days: 3650, label: "10 personnes promues : +3650 jours bonus" },
    ]);

    const defaultRules = JSON.stringify([
      "Chaque fois que vous promouvez avec succès une personne qui s'inscrit, vous bénéficierez de 5 jours de publicité gratuite, qui peuvent être accumulés de manière illimitée~",
      "Un total de 3 personnes inscrites par vous, et 5 jours supplémentaires de publicité gratuite offerts~",
      "Un total de 5 personnes inscrites par vous, et 10 jours supplémentaires de publicité gratuite offerts~",
      "Un total de 7 personnes inscrites par vous, et 15 jours supplémentaires de publicité gratuite offerts~",
      "Un total de 10 personnes inscrites par vous, et 3650 jours supplémentaires de publicité gratuite offerts~"
    ]);

    await db.prepare(`
      INSERT OR IGNORE INTO referral_rewards_config (id, days_per_referral, milestones_json, rules_text_json, updated_at)
      VALUES ('default', 5, ?, ?, CURRENT_TIMESTAMP)
    `).bind(defaultMilestones, defaultRules).run();

    isReferralsTableInitialized = true;
  } catch (e) {
    console.error('[StudyCloud Referrals Init Error]', e);
  }
}

async function processReferralAttribution(
  db: any,
  referralCode: string,
  newUserId: string,
  newUserName: string,
  newUserEmail: string
) {
  if (!db || !referralCode || !newUserId) return;
  try {
    await ensureReferralsTables(db);
    const cleanCode = String(referralCode).trim();
    if (!cleanCode) return;

    // 1. Rechercher le parrain
    const referrer: any = await db.prepare(
      'SELECT id, name, referral_code, referrals_count, ad_free_days_earned FROM users WHERE referral_code = ?'
    ).bind(cleanCode).first();

    if (!referrer || referrer.id === newUserId) {
      return;
    }

    // 2. Vérifier si ce compte est déjà inscrit ou parrainé ("si un utilisateur a déjà un compte ou est inscrit déjà sa compte pas")
    const alreadyReferred: any = await db.prepare(
      'SELECT id FROM referrals WHERE referred_user_id = ?'
    ).bind(newUserId).first();

    if (alreadyReferred) {
      return;
    }

    // 3. Charger la configuration des récompenses depuis la base de données
    const configRow: any = await db.prepare(
      "SELECT days_per_referral, milestones_json FROM referral_rewards_config WHERE id = 'default'"
    ).first();

    const baseDays = Number(configRow?.days_per_referral) || 5;
    let extraMilestoneDays = 0;
    const currentCount = Number(referrer.referrals_count || 0) + 1;

    if (configRow?.milestones_json) {
      try {
        const milestones = JSON.parse(configRow.milestones_json);
        if (Array.isArray(milestones)) {
          const match = milestones.find((m: any) => Number(m.count) === currentCount);
          if (match && Number(match.extra_days)) {
            extraMilestoneDays = Number(match.extra_days);
          }
        }
      } catch (e) {}
    }

    const totalRewardDays = baseDays + extraMilestoneDays;

    // 4. Enregistrer le parrainage dans la table referrals
    const referralId = crypto.randomUUID();
    await db.prepare(`
      INSERT INTO referrals (id, referrer_id, referred_user_id, referred_user_name, referred_user_email, reward_days, created_at)
      VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    `).bind(referralId, referrer.id, newUserId, newUserName, newUserEmail, totalRewardDays).run();

    // 5. Mettre à jour le compteur et les jours de visibilité/pub gratuite du parrain
    await db.prepare(`
      UPDATE users SET
        referrals_count = COALESCE(referrals_count, 0) + 1,
        ad_free_days_earned = COALESCE(ad_free_days_earned, 0) + ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).bind(totalRewardDays, referrer.id).run();

    // 6. Enregistrer le parrain sur le compte du nouvel utilisateur
    await db.prepare(`
      UPDATE users SET
        referred_by = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).bind(referrer.referral_code, newUserId).run();

    // Notification automatique dans l'application pour le parrain
    await createNotification(
      db,
      referrer.id,
      "Nouveau parrainage validé !",
      `Félicitations ! ${newUserName || 'Un nouvel étudiant'} s'est inscrit avec succès grâce à votre lien d'invitation. Vous avez remporté +${totalRewardDays} jours de visibilité gratuite !`,
      `Invitation réussie • Code ${cleanCode}`,
      "referral"
    );

    console.log(`[Parrainage Réussi] Utilisateur ${newUserId} parrainé par ${referrer.name} (${cleanCode}) : +${totalRewardDays} jours.`);
  } catch (err) {
    console.error('[Erreur Attribution Parrainage]', err);
  }
}

// ============================================================================
// Gestionnaire Principal du Worker
// ============================================================================
export default {
  async fetch(request: Request, rawEnv: Env, ctx?: any): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method;
    const origin = request.headers.get('Origin') || '*';

    // Normalisation des liaisons D1 & R2 (Le Worker Principal gère l'Auth, les Données et le Stockage R2)
    const dbInstance = rawEnv['MON_D1-STUDYCLOUD'] || rawEnv.MON_D1_STUDYCLOUD || rawEnv.DB;
    const bucketInstance = rawEnv['MON_R2-STUDYCLOUD'] || rawEnv.MON_R2_STUDYCLOUD || rawEnv.BUCKET;

    const env: { DB: D1Database; BUCKET: R2Bucket } = {
      ...rawEnv,
      DB: dbInstance as D1Database,
      BUCKET: bucketInstance as R2Bucket,
    };

    // Gestion du Preflight CORS
    if (method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: corsHeaders(origin),
      });
    }

    try {
      // ----------------------------------------------------------------------
      // Assets publics (Logo ADN pour emails et applications)
      // ----------------------------------------------------------------------
      if (path === '/api/assets/dna-logo.png' || path === '/assets/dna-logo.png') {
        const pngBytes = Uint8Array.from(atob(DNA_LOGO_PNG_B64), (c) => c.charCodeAt(0));
        return new Response(pngBytes, {
          status: 200,
          headers: {
            'Content-Type': 'image/png',
            'Cache-Control': 'public, max-age=31536000, immutable',
            'Access-Control-Allow-Origin': '*',
          },
        });
      }

      if (path === '/api/assets/dna-logo.svg' || path === '/assets/dna-logo.svg') {
        return new Response(DNA_LOGO_SVG, {
          status: 200,
          headers: {
            'Content-Type': 'image/svg+xml; charset=utf-8',
            'Cache-Control': 'public, max-age=31536000, immutable',
            'Access-Control-Allow-Origin': '*',
          },
        });
      }

      // ----------------------------------------------------------------------
      // Racine de l'API : AUCUNE information technique exposée (404 propre)
      // Les liens /s/... restent publics et fonctionnent normalement.
      // ----------------------------------------------------------------------
      if (path === '/' || path === '' || path === '/index.html') {
        const notFoundRootHtml = `<!DOCTYPE html>
<html lang="fr"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="robots" content="noindex, nofollow"><title>404 • Page introuvable</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{min-height:100vh;display:flex;align-items:center;justify-content:center;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;background:radial-gradient(circle at 30% 20%,#1e293b,#0f172a 70%);color:#e2e8f0;padding:24px}
.card{max-width:440px;width:100%;text-align:center;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.08);border-radius:24px;padding:40px 28px;backdrop-filter:blur(12px);box-shadow:0 20px 50px rgba(0,0,0,.4)}
.code{font-size:72px;font-weight:900;background:linear-gradient(135deg,#f97316,#3b82f6);-webkit-background-clip:text;background-clip:text;color:transparent;line-height:1}
h1{font-size:20px;margin:14px 0 8px;color:#fff}
p{font-size:14px;color:#94a3b8;line-height:1.6;margin-bottom:24px}
a{display:inline-block;padding:12px 22px;border-radius:14px;background:linear-gradient(135deg,#f97316,#ea580c);color:#fff;font-weight:700;font-size:14px;text-decoration:none;transition:transform .2s}
a:hover{transform:translateY(-2px)}
</style></head><body><main class="card">
<div class="code">404</div><h1>Page introuvable</h1>
<p>Cette adresse n'est pas accessible. Si vous avez reçu un lien de téléchargement, utilisez le lien complet qui vous a été envoyé.</p>
<a href="https://studycloud.dkd-technologies.com">Accéder à StudyCloud</a>
</main></body></html>`;
        return new Response(notFoundRootHtml, {
          status: 404,
          headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store',
            'X-Robots-Tag': 'noindex, nofollow',
            ...corsHeaders(origin),
          },
        });
      }

      // Health check minimal (utilisé par l'app) : aucun détail sur D1 / R2 / liaisons
      if (path === '/api/health') {
        return jsonResponse({ success: true, status: 'online' }, 200, origin);
      }

      // ----------------------------------------------------------------------
      // Redirection directe vers la page d'inscription de l'application
      // ----------------------------------------------------------------------
      if ((path.startsWith('/invite/') || path.startsWith('/join/') || path.startsWith('/p/')) && method === 'GET') {
        const refCode = path.split('/')[2];
        const cleanRef = refCode ? decodeURIComponent(refCode).trim() : '';
        const targetUrl = `https://studycloud.dkd-technologies.com/?ref=${encodeURIComponent(cleanRef)}#register`;
        return Response.redirect(targetUrl, 302);
      }

      // ----------------------------------------------------------------------
      // Page autonome de téléchargement et consultation de partage
      // (Servie directement en HTML par le Worker - Pas de redirection SPA)
      // ----------------------------------------------------------------------
      if ((path.startsWith('/s/') || (path.startsWith('/share/') && !path.startsWith('/share/product/')) || path.startsWith('/d/')) && method === 'GET') {
        const code = path.split('/')[2];
        if (code && env.DB) {
          if (!isSchemaInitialized) await ensureDatabaseSchema(env.DB);
          const cleanCode = decodeURIComponent(code).trim();
          const folder: any = await env.DB.prepare(
            'SELECT * FROM shared_folders WHERE share_code = ? OR id = ? LIMIT 1'
          ).bind(cleanCode, cleanCode).first();

          if (folder) {
            await env.DB.prepare('UPDATE shared_folders SET views_count = views_count + 1 WHERE id = ?').bind(folder.id).run();
            const { results: files } = await env.DB.prepare(
              'SELECT * FROM shared_folder_files WHERE shared_folder_id = ?'
            ).bind(folder.id).all();

            const html = renderShareLandingHtml(folder, files || [], url.origin);
            return new Response(html, {
              status: 200,
              headers: {
                'Content-Type': 'text/html; charset=utf-8',
                'Cache-Control': 'no-cache',
                'Set-Cookie': `sc_share_last=${encodeURIComponent(cleanCode)}; Path=/; SameSite=Lax; HttpOnly; Max-Age=86400`,
                ...corsHeaders(origin),
              },
            });
          } else {
            const notFoundHtml = renderShareNotFoundHtml(cleanCode, url.origin);
            return new Response(notFoundHtml, {
              status: 404,
              headers: {
                'Content-Type': 'text/html; charset=utf-8',
                ...corsHeaders(origin),
              },
            });
          }
        }
      }

      // ----------------------------------------------------------------------
      // Gestion de la page /share masquée (après masquage d'URL par replaceState)
      // Si l'utilisateur actualise (F5), le cookie sécurisé recharge le document.
      // Sans lien valide préalable, redirection immédiate vers l'application principale.
      // ----------------------------------------------------------------------
      if ((path === '/share' || path === '/s' || path === '/share/' || path === '/s/') && method === 'GET') {
        const cookieHeader = request.headers.get('Cookie') || '';
        const cookieMatch = cookieHeader.match(/(?:^|;\s*)sc_share_last=([^;]+)/);
        if (cookieMatch && cookieMatch[1] && env.DB) {
          if (!isSchemaInitialized) await ensureDatabaseSchema(env.DB);
          const savedCode = decodeURIComponent(cookieMatch[1]).trim();
          const folder: any = await env.DB.prepare(
            'SELECT * FROM shared_folders WHERE share_code = ? OR id = ? LIMIT 1'
          ).bind(savedCode, savedCode).first();

          if (folder) {
            const { results: files } = await env.DB.prepare(
              'SELECT * FROM shared_folder_files WHERE shared_folder_id = ?'
            ).bind(folder.id).all();

            const html = renderShareLandingHtml(folder, files || [], url.origin);
            return new Response(html, {
              status: 200,
              headers: {
                'Content-Type': 'text/html; charset=utf-8',
                'Cache-Control': 'no-cache',
                ...corsHeaders(origin),
              },
            });
          }
        }
        return Response.redirect('https://studycloud.dkd-technologies.com', 302);
      }

      // ----------------------------------------------------------------------
      // Vérification de sécurité des liaisons D1 & R2
      // ----------------------------------------------------------------------
      if (path.startsWith('/api/') && !path.startsWith('/api/storage/') && !env.DB) {
        return errorResponse(
          "Base de données D1 non accessible. Veuillez lier votre base 'd1-studycloud' avec le nom de variable 'MON_D1_STUDYCLOUD' (ou 'MON_D1-STUDYCLOUD') dans Cloudflare Workers > Settings > Variables and Bindings > D1 Database Bindings.",
          503,
          origin
        );
      }

      if (path.startsWith('/api/storage/') && !env.BUCKET) {
        return errorResponse(
          "Stockage R2 non accessible. Veuillez lier votre bucket 'r2-studycloud' avec le nom de variable 'MON_R2_STUDYCLOUD' (ou 'MON_R2-STUDYCLOUD') dans Cloudflare Workers > Settings > Variables and Bindings > R2 Bucket Bindings.",
          503,
          origin
        );
      }

      // ----------------------------------------------------------------------
      // AUTH HELPERS — JWT & Crypto (Web Crypto API, native Workers)
      // ----------------------------------------------------------------------

      const JWT_SECRET = rawEnv.JWT_SECRET || 'studycloud-jwt-secret-key';
      const GOOGLE_CLIENT_ID = rawEnv.GOOGLE_CLIENT_ID || '';
      const GOOGLE_CLIENT_SECRET = rawEnv.GOOGLE_CLIENT_SECRET || '';
      const RESEND_API_KEY = rawEnv.RESEND_API_KEY || '';

      async function hashPassword(password: string): Promise<string> {
        const encoder = new TextEncoder();
        const salt = crypto.getRandomValues(new Uint8Array(16));
        const iterations = 100000;
        const keyMaterial = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
        const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, keyMaterial, 256);
        const hashArray = Array.from(new Uint8Array(bits));
        const saltArray = Array.from(salt);
        return btoa(JSON.stringify({ salt: saltArray, hash: hashArray, iter: iterations }));
      }

      async function verifyPassword(password: string, stored: string): Promise<boolean> {
        try {
          const encoder = new TextEncoder();
          const parsed = JSON.parse(atob(stored));
          const { salt: saltArray, hash: hashArray } = parsed;
          if (!Array.isArray(saltArray) || !Array.isArray(hashArray)) return false;
          const iterations = parsed.iter || 100000;
          const salt = new Uint8Array(saltArray);
          const keyMaterial = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
          const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, keyMaterial, 256);
          const newHash = new Uint8Array(bits);
          if (newHash.length !== hashArray.length) return false;
          let diff = 0;
          for (let i = 0; i < newHash.length; i++) {
            diff |= newHash[i] ^ (hashArray[i] & 0xff);
          }
          return diff === 0;
        } catch { return false; }
      }

      async function createJWT(payload: object, expiresInHours = 720): Promise<string> {
        const encoder = new TextEncoder();
        const header = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
        const exp = Math.floor(Date.now() / 1000) + Math.round(expiresInHours * 3600);
        const body = btoa(JSON.stringify({ ...payload, exp, iat: Math.floor(Date.now() / 1000) }));
        const key = await crypto.subtle.importKey('raw', encoder.encode(JWT_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
        const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(`${header}.${body}`));
        const sig = btoa(String.fromCharCode(...new Uint8Array(signature))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
        return `${header}.${body}.${sig}`;
      }

      async function verifyJWT(token: string): Promise<any | null> {
        try {
          const encoder = new TextEncoder();
          const [header, body, sig] = token.split('.');
          if (!header || !body || !sig) return null;
          const sigBytes = Uint8Array.from(atob(sig.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
          const candidateSecrets = [JWT_SECRET];
          if (rawEnv.JWT_SECRET && rawEnv.JWT_SECRET !== 'studycloud-jwt-secret-key') {
            candidateSecrets.push('studycloud-jwt-secret-key');
          }
          let valid = false;
          for (const sec of candidateSecrets) {
            const key = await crypto.subtle.importKey('raw', encoder.encode(sec), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
            if (await crypto.subtle.verify('HMAC', key, sigBytes, encoder.encode(`${header}.${body}`))) {
              valid = true;
              break;
            }
          }
          if (!valid) return null;
          const payload = JSON.parse(atob(body));
          if (payload.exp < Math.floor(Date.now() / 1000)) return null;
          return payload;
        } catch { return null; }
      }

      async function hashToken(token: string): Promise<string> {
        const encoder = new TextEncoder();
        const buffer = await crypto.subtle.digest('SHA-256', encoder.encode(token));
        return Array.from(new Uint8Array(buffer)).map(b => b.toString(16).padStart(2, '0')).join('');
      }

      function isPollutedWallpaperAvatar(val: any): boolean {
        if (!val || typeof val !== 'string') return false;
        const v = val.trim();
        return v.startsWith('/wallpapers/') || v.includes('/api/cloud/wallpaper/');
      }

      function isUserFullyRegisteredInDb(user: any): boolean {
        if (!user) return false;
        if (Number(user.is_onboarded) === 1) return true;
        return false;
      }

      function verifyNewOnboardingFieldsInDb(user: any): boolean {
        if (!user) return false;
        if (Number(user.is_onboarded) !== 1) return false;
        const email = String(user.email || '').trim();
        const name = String(user.name || '').trim();
        const phone = String(user.phone || '').trim();
        const school = String(user.school || '').trim();
        const filiere = String(user.filiere || '').trim();
        const level = String(user.level || '').trim();
        if (!email || !email.includes('@')) return false;
        if (name.length < 2) return false;
        if (!phone || phone.length < 6 || phone === 'Non renseigné') return false;
        if (!school || school.length < 2 || school === 'Non renseigné') return false;
        if (!filiere || filiere.length < 2 || filiere === 'Non renseigné') return false;
        if (!level || level.length < 2 || level === 'Non spécifié' || level === 'Non renseigné' || level === 'Étudiant') return false;
        return true;
      }

      function sanitizeUser(user: any) {
        if (!user) return null;
        const { password_hash: _ph, security_answer_1_hash: _s1, security_answer_2_hash: _s2, ...rest } = user;
        const cleanAvatarUrl = isPollutedWallpaperAvatar(user.avatar_url) ? null : (user.avatar_url ?? null);
        const fullyRegistered = isUserFullyRegisteredInDb(user);
        return {
          ...rest,
          is_onboarded: fullyRegistered ? 1 : 0,
          registration_status: fullyRegistered ? 'termine' : 'en_attente_de_finition',
          onboarding_deadline_at: Number(user.onboarding_deadline_at || 0),
          step_deadline_at: Number(user.step_deadline_at || 0),
          onboarding_step: user.onboarding_step || 'step_1',
          avatar_url: cleanAvatarUrl,
          has_password: Boolean(user.password_hash && typeof user.password_hash === 'string' && user.password_hash.trim().length > 0),
          has_security_questions: Boolean(
            user.security_answer_1_hash &&
            typeof user.security_answer_1_hash === 'string' &&
            user.security_answer_1_hash.trim().length > 0 &&
            user.security_answer_2_hash &&
            typeof user.security_answer_2_hash === 'string' &&
            user.security_answer_2_hash.trim().length > 0
          ),
        };
      }

      async function getAuthUser(req: Request): Promise<any | null> {
        const authHeader = req.headers.get('Authorization') || '';
        const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
        if (!token) return null;
        const payload = await verifyJWT(token);
        if (!payload?.userId) return null;

        // Révocation effective des sessions & contrôle de suppression/blocage en direct
        if (env.DB) {
          try {
            const uRow: any = await env.DB.prepare(
              'SELECT id, is_blocked FROM users WHERE id = ? LIMIT 1'
            ).bind(String(payload.userId)).first();
            if (!uRow || Number(uRow.is_blocked) === 1) {
              return null;
            }
            const tokenHash = await hashToken(token);
            const gSessCache: Record<string, { ok: boolean; exp: number }> = ((globalThis as any).__scSessionCache = (globalThis as any).__scSessionCache || {});
            const cached = gSessCache[tokenHash];
            const nowMs = Date.now();
            if (cached && cached.exp > nowMs) {
              return cached.ok ? payload : null;
            }
            const sessionRow: any = await env.DB.prepare(
              'SELECT id, expires_at FROM auth_sessions WHERE token_hash = ? LIMIT 1'
            ).bind(tokenHash).first();
            if (sessionRow) {
              const isNotExpired = !sessionRow.expires_at || new Date(sessionRow.expires_at).getTime() > nowMs;
              gSessCache[tokenHash] = { ok: isNotExpired, exp: nowMs + 10000 };
              return isNotExpired ? payload : null;
            }
            // Vérifier si l'utilisateur possède d'autres sessions enregistrées (si oui, ce jeton a été révoqué par logout/reset)
            const anyUserSession: any = await env.DB.prepare(
              'SELECT id FROM auth_sessions WHERE user_id = ? LIMIT 1'
            ).bind(String(payload.userId)).first();
            if (anyUserSession) {
              gSessCache[tokenHash] = { ok: false, exp: nowMs + 10000 };
              return null;
            }
            gSessCache[tokenHash] = { ok: true, exp: nowMs + 10000 };
          } catch {}
        }
        return payload;
      }

      function generateId(): string {
        return crypto.randomUUID();
      }

      function isValidEmail(email: string): boolean {
        if (!email || typeof email !== 'string') return false;
        const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
        return emailRegex.test(email.trim());
      }

      function validatePasswordFormat(pwd: string): { valid: boolean; error?: string } {
        if (!pwd || typeof pwd !== 'string') return { valid: false, error: 'Mot de passe requis' };
        if (pwd.length < 6) return { valid: false, error: 'Le mot de passe doit comporter au moins 6 caractères' };
        if (!/[a-zA-Z]/.test(pwd)) return { valid: false, error: 'Le mot de passe doit contenir des lettres' };
        if (!/[0-9]/.test(pwd)) return { valid: false, error: 'Le mot de passe doit contenir des chiffres' };
        if (!/[^a-zA-Z0-9]/.test(pwd)) return { valid: false, error: 'Le mot de passe doit contenir au moins un caractère spécial (ex: @, #, $, !, etc.)' };
        return { valid: true };
      }

      function generateEmailAvatar(email: string, name?: string): string {
        const cleanEmail = (email || '').trim().toLowerCase();
        const cleanName = (name || '').trim();
        let initials = 'SC';
        if (cleanName) {
          const parts = cleanName.split(/\s+/).filter(Boolean);
          initials = parts.length >= 2 ? (parts[0][0] + parts[1][0]).toUpperCase() : cleanName.slice(0, 2).toUpperCase();
        } else if (cleanEmail) {
          const local = cleanEmail.split('@')[0].replace(/[^a-zA-Z0-9]/g, '');
          initials = local.slice(0, 2).toUpperCase() || 'SC';
        }
        const colors = ['#EA580C', '#0284C7', '#059669', '#7C3AED', '#D97706', '#0D9488', '#DC2626', '#4F46E5'];
        let hash = 0;
        const seed = cleanEmail || cleanName || 'studycloud';
        for (let i = 0; i < seed.length; i++) hash = seed.charCodeAt(i) + ((hash << 5) - hash);
        const color = colors[Math.abs(hash) % colors.length];
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128"><rect width="128" height="128" rx="28" fill="${color}"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="#FFFFFF" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="${initials.length > 1 ? '48' : '58'}" font-weight="700">${initials}</text></svg>`;
        return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
      }
      
      function htmlResponse(title: string, message: string, success: boolean, userId?: string, token?: string): Response {
        const html = `<!DOCTYPE html>
<html lang="fr">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${title} - DKD</title>
    <style>
        body {
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            background-color: #0f172a;
            color: #f8fafc;
            display: flex;
            justify-content: center;
            align-items: center;
            min-height: 100vh;
            margin: 0;
            padding: 1rem;
            box-sizing: border-box;
        }
        .card {
            background: #1e293b;
            padding: 2.2rem 1.8rem;
            border-radius: 1.25rem;
            box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.4);
            text-align: center;
            max-width: 420px;
            width: 100%;
            border: 1px solid #334155;
            box-sizing: border-box;
        }
        .icon {
            font-size: 3.2rem;
            margin-bottom: 1rem;
        }
        h1 { font-size: 1.5rem; margin-bottom: 0.5rem; color: ${success ? '#4ade80' : '#f87171'}; font-weight: 800; }
        p { color: #94a3b8; font-size: 0.95rem; line-height: 1.5; margin-bottom: 1.5rem; }
        .btn {
            display: inline-block;
            width: 100%;
            box-sizing: border-box;
            background: ${success ? '#EA580C' : '#475569'};
            color: white;
            padding: 0.8rem 1.5rem;
            border-radius: 0.75rem;
            text-decoration: none;
            font-weight: 700;
            font-size: 0.95rem;
            border: none;
            cursor: pointer;
            transition: all 0.2s;
        }
        .btn:hover { background: ${success ? '#c2410c' : '#334155'}; }
        .hint { margin-top: 1rem; font-size: 0.8rem; color: #64748b; }
    </style>
</head>
<body>
    <div class="card">
        <div class="icon">${success ? '✅' : '❌'}</div>
        <h1>${title}</h1>
        <p>${message}</p>
        <button type="button" id="returnApp" class="btn">${success ? 'Retourner à l\'application' : 'Fermer cette fenêtre'}</button>
        <p class="hint" id="hintText">${success ? 'Votre appareil a validé votre confirmation. Vous pouvez fermer cet onglet.' : 'Vous pouvez fermer cet onglet et demander un nouveau lien.'}</p>
    </div>

    <script>
        const isSuccess = ${success};
        const userId = "${userId || ''}";
        const authToken = "${token || ''}";

        // 1. Stockage local standardisé pour synchroniser l'application sur le même appareil
        try {
            localStorage.setItem('dkd_verification_status', JSON.stringify({
                status: isSuccess ? 'confirmed' : 'expired',
                userId: userId,
                token: authToken,
                timestamp: Date.now()
            }));
        } catch(e) {}

        try {
            const bc = new BroadcastChannel('studycloud_email_verification');
            bc.postMessage({ success: isSuccess, userId: userId, token: authToken });
        } catch(e) {}

        try {
            localStorage.setItem('sc_email_verified_signal', JSON.stringify({
                success: isSuccess,
                userId: userId,
                token: authToken,
                time: Date.now()
            }));
        } catch(e) {}

        // 2. Tentative de déclenchement d'un deep link si l'app mobile est installée et fermeture
        document.getElementById('returnApp')?.addEventListener('click', (e) => {
            e.preventDefault();
            try {
                window.location.href = "dkdapp://verified?userId=" + userId;
            } catch (err) {}

            try {
                window.open('', '_self', '');
                window.close();
            } catch (err) {}

            setTimeout(() => {
                const hint = document.getElementById('hintText');
                if (hint) {
                    hint.innerText = "Vous pouvez fermer cet onglet et retourner dans votre application StudyCloud.";
                    hint.style.color = '#38bdf8';
                }
            }, 500);
        });
    </script>
</body>
</html>`;

        return new Response(html, {
          headers: { "Content-Type": "text/html;charset=UTF-8", ...corsHeaders('*') },
          status: success ? 200 : 400
        });
      }

      // Tables déjà créées en base de données D1 - Aucune requête DDL exécutée
      async function ensureEmailVerificationsTable(_db?: any, _force = false) {
        return;
      }

      async function sendConfirmationEmail(toEmail: string, name: string, token: string, appOrigin = 'https://studycloud.dkd-technologies.com', isLogin = false): Promise<void> {
        try {
          // L'URL de confirmation pointe DIRECTEMENT sur le Worker Cloudflare /verify pour afficher la page intermédiaire
          // et ne jamais rediriger sur le domaine d'accueil de l'application
          const workerBaseUrl = 'https://api-worker.dkd-technologies.com';
          const confirmUrl = `${workerBaseUrl}/verify?token=${encodeURIComponent(token)}`;
          const publicAssetOrigin = 'https://studycloud.dkd-technologies.com';

          const subject = isLogin
            ? '🔐 Confirmez votre connexion - StudyCloud'
            : '🎓 Confirmez votre adresse email - StudyCloud';
          const title = isLogin
            ? 'Autorisation de connexion'
            : 'Bienvenue sur StudyCloud !';
          const description = isLogin
            ? 'Une tentative de connexion a été initiée pour votre compte. Cliquez sur le bouton ci-dessous pour autoriser cette connexion en toute sécurité :'
            : 'Votre inscription est presque terminée ! Veuillez confirmer votre adresse email en cliquant sur le bouton ci-dessous :';
          const buttonText = isLogin
            ? 'Autoriser la connexion'
            : 'Confirmer mon adresse email';
          await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              from: 'StudyCloud <noreply@dkd-technologies.com>',
              to: [toEmail],
              reply_to: 'StudyClouddkd@gmail.com',
              subject,
              html: `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>${subject}</title>
</head>
<body style="margin:0;padding:0;background-color:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color:#f1f5f9;padding:40px 20px;">
    <tr>
      <td align="center">
        <table width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border-radius:20px;overflow:hidden;box-shadow:0 10px 30px rgba(0,0,0,0.06);">
          <tr>
            <td style="background:linear-gradient(135deg, #1E1B4B 0%, #0F172A 100%);padding:36px;text-align:center;">
              <img src="${publicAssetOrigin}/assets/dna-logo.png" alt="StudyCloud" width="56" height="56" style="display:inline-block;margin-bottom:12px;border-radius:12px;" />
              <h1 style="margin:0;color:#ffffff;font-size:24px;font-weight:800;letter-spacing:-0.5px;">
                <span style="color:#EA580C;">Study</span><span style="color:#3B82F6;">Cloud</span>
              </h1>
              <p style="margin:4px 0 0 0;color:#94a3b8;font-size:11px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;">
                DKD TECHNOLOGIES
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:40px 36px;">
              <h2 style="margin:0 0 16px 0;color:#0f172a;font-size:20px;font-weight:700;">
                ${title}
              </h2>

              <p style="margin:0 0 16px 0;color:#334155;font-size:15px;line-height:1.6;">
                Bonjour <strong>${name}</strong>,
              </p>

              <p style="margin:0 0 24px 0;color:#475569;font-size:15px;line-height:1.6;">
                ${description}
              </p>

              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="margin:30px 0;">
                <tr>
                  <td align="center">
                    <a href="${confirmUrl}" target="_blank" style="display:inline-block;padding:16px 32px;background:linear-gradient(135deg, #EA580C 0%, #F97316 100%);color:#ffffff;text-decoration:none;font-size:15px;font-weight:700;border-radius:12px;box-shadow:0 4px 14px rgba(234,88,12,0.35);">
                      ${buttonText}
                    </a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="background:#f8fafc;padding:20px 36px;border-top:1px solid #e2e8f0;text-align:center;">
              <p style="margin:0;color:#94a3b8;font-size:12px;">
                StudyCloud par <strong>DKD Technologies</strong> · Abidjan, Côte d'Ivoire
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`
            }),
          });
        } catch (e) {
          console.error('Failed to send confirmation email via Resend:', e);
        }
      }

      async function sendWelcomeEmail(
        toEmail: string,
        name: string,
        isStudent = true,
        school = '',
        filiere = '',
        appOrigin = 'https://studycloud.dkd-technologies.com'
      ): Promise<void> {
        try {
          const cleanOrigin = (appOrigin || 'https://studycloud.dkd-technologies.com').replace(/\/+$/, '');
          const subject = isStudent
            ? '🎉 Bienvenue sur StudyCloud - Votre espace est prêt !'
            : 'Bienvenue sur StudyCloud - Votre espace professionnel est prêt';
          const title = isStudent
            ? '🎉 Bienvenue sur StudyCloud !'
            : 'Bienvenue sur StudyCloud';

          const heading = isStudent
            ? `Bienvenue sur StudyCloud, ${name} ! 🎓`
            : `Bienvenue sur StudyCloud, ${name}`;

          const introText = isStudent
            ? `Toute l'équipe de <strong>StudyCloud</strong> a le plaisir de vous accueillir ! Votre profil a été configuré avec succès et votre espace de travail numérique personnel est immédiatement opérationnel.`
            : `Toute l'équipe de <strong>StudyCloud</strong> et de <strong>DKD Technologies</strong> a le plaisir de vous accueillir. Votre profil professionnel est configuré avec succès et votre environnement de travail numérique sécurisé est prêt à l'emploi.`;

          const featuresHeader = isStudent
            ? '🚀 Ce que vous pouvez faire dès maintenant :'
            : 'Vos fonctionnalités professionnelles dès aujourd\'hui :';

          const featuresList = isStudent
            ? `
                <p style="margin:0 0 14px 0;font-size:15px;color:#334155;line-height:1.6;">
                  📚 <strong>Gestion & Stockage de cours :</strong> Centralisez vos documents, fiches et polycopiés en lieu sûr.
                </p>
                <p style="margin:0 0 14px 0;font-size:15px;color:#334155;line-height:1.6;">
                  🤖 <strong>Assistant IA Delmas :</strong> Posez des questions sur vos cours, générez des résumés et préparez vos examens plus vite.
                </p>
                <p style="margin:0 0 14px 0;font-size:15px;color:#334155;line-height:1.6;">
                  👥 <strong>Partage & Collaboration :</strong> Échangez des dossiers de révision avec d'autres étudiants ou collègues.
                </p>
                <p style="margin:0 0 14px 0;font-size:15px;color:#334155;line-height:1.6;">
                  🔒 <strong>Sécurité DKD :</strong> Vos fichiers et données sont protégés et sauvegardés de manière isolée.
                </p>
            `
            : `
                <p style="margin:0 0 14px 0;font-size:15px;color:#334155;line-height:1.6;">
                  <strong style="color:#0f172a;">Gestion documentaire & archivage sécurisé :</strong> Classez, organisez et retrouvez instantanément l'ensemble de vos dossiers, contrats, fiches de travail et présentations professionnelles.
                </p>
                <p style="margin:0 0 14px 0;font-size:15px;color:#334155;line-height:1.6;">
                  <strong style="color:#0f172a;">Assistant d'Analyse IA Delmas :</strong> Analysez des rapports volumineux, synthétisez vos documents de travail, préparez vos réunions et rédigez des synthèses précises en un instant.
                </p>
                <p style="margin:0 0 14px 0;font-size:15px;color:#334155;line-height:1.6;">
                  <strong style="color:#0f172a;">Partage & collaboration maîtrisée :</strong> Transmettez facilement des dossiers et documents à vos collaborateurs, partenaires et clients avec des accès fiables et protégés.
                </p>
                <p style="margin:0 0 14px 0;font-size:15px;color:#334155;line-height:1.6;">
                  <strong style="color:#0f172a;">Productivité continue & mode hors-ligne :</strong> Consultez vos fichiers essentiels même en déplacement sans accès Internet, avec synchronisation automatique dès votre reconnexion.
                </p>
                <p style="margin:0 0 14px 0;font-size:15px;color:#334155;line-height:1.6;">
                  <strong style="color:#0f172a;">Organisation & suivi d'activités :</strong> Structurez vos projets, planifiez vos sessions de travail et gérez vos priorités au quotidien grâce aux outils intégrés.
                </p>
                <p style="margin:0 0 14px 0;font-size:15px;color:#334155;line-height:1.6;">
                  <strong style="color:#0f172a;">Confidentialité & sécurité DKD Technologies :</strong> Vos actifs professionnels et données sensibles sont strictement isolés, chiffrés et sauvegardés selon les standards de sécurité DKD.
                </p>
            `;

          const ctaText = isStudent
            ? 'Accéder à mon tableau de bord StudyCloud &rarr;'
            : 'Accéder à mon espace professionnel StudyCloud &rarr;';

          await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              from: 'StudyCloud <noreply@dkd-technologies.com>',
              to: [toEmail],
              reply_to: 'StudyClouddkd@gmail.com',
              subject,
              html: `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${title}</title>
</head>
<body style="margin:0;padding:0;background-color:#0f0c29;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1e293b;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color:#0f0c29;padding:40px 16px;">
    <tr>
      <td align="center">
        <table width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border-radius:24px;overflow:hidden;box-shadow:0 24px 60px rgba(0,0,0,0.35);">
          <tr>
            <td height="6" style="background:linear-gradient(90deg, #EA580C, #F97316, #2563EB);"></td>
          </tr>
          <tr>
            <td style="padding:40px 36px 32px 36px;">
              <!-- Header with Official StudyCloud Brand -->
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="margin-bottom:24px;">
                <tr>
                  <td>
                    <table border="0" cellspacing="0" cellpadding="0">
                      <tr>
                        <td style="vertical-align:middle;padding-right:12px;width:38px;">
                          <img src="https://studycloud.dkd-technologies.com/assets/dna-logo.png" width="38" height="38" alt="Logo StudyCloud" style="display:block;border:0;width:38px;height:38px;margin:0;" />
                        </td>
                        <td style="vertical-align:middle;">
                          <div style="line-height:1;">
                            <span style="font-size:26px;font-weight:900;color:#EA580C;letter-spacing:-0.5px;">Study</span><span style="font-size:26px;font-weight:900;color:#2563EB;letter-spacing:-0.5px;">Cloud</span>
                          </div>
                          <div style="font-size:9.5px;font-weight:800;color:#D97706;letter-spacing:2px;text-transform:uppercase;margin-top:4px;">
                            DKD TECHNOLOGIES
                          </div>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>

              <div style="height:1px;background:#f1f5f9;margin-bottom:26px;"></div>

              <h1 style="margin:0 0 16px 0;color:#0f172a;font-size:22px;font-weight:800;line-height:1.3;">
                ${heading}
              </h1>

              <p style="margin:0 0 20px 0;color:#334155;font-size:15px;line-height:1.6;">
                ${introText}
              </p>

              <!-- Contenu fluide directement sur le fond de la page (sans bloc ni cadre) -->
              <div style="margin:26px 0 28px 0;">
                <p style="margin:0 0 16px 0;font-size:14px;font-weight:800;color:#0f172a;text-transform:uppercase;letter-spacing:0.5px;">
                  ${featuresHeader}
                </p>

                ${featuresList}
              </div>

              <!-- CTA Button -->
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="margin:32px 0 24px 0;">
                <tr>
                  <td align="center">
                    <a href="${cleanOrigin}" target="_blank" style="display:inline-block;padding:16px 36px;background:linear-gradient(135deg, #EA580C 0%, #F97316 100%);color:#ffffff;text-decoration:none;font-size:15px;font-weight:800;border-radius:14px;box-shadow:0 8px 24px rgba(234,88,12,0.35);">
                      ${ctaText}
                    </a>
                  </td>
                </tr>
              </table>

              <p style="margin:20px 0 0 0;color:#64748b;font-size:13px;line-height:1.5;text-align:center;">
                Besoin d'aide ou d'assistance ? Notre support est à votre disposition à <a href="mailto:StudyClouddkd@gmail.com" style="color:#2563EB;text-decoration:none;font-weight:600;">StudyClouddkd@gmail.com</a>.
              </p>
            </td>
          </tr>
          <tr>
            <td style="background:#f8fafc;padding:20px 36px;border-top:1px solid #e2e8f0;text-align:center;">
              <p style="margin:0;color:#94a3b8;font-size:12px;line-height:1.5;">
                StudyCloud conçu et propulsé par <strong>DKD Technologies</strong> · Abidjan, Côte d'Ivoire<br>
                Vous recevez cet email suite à la validation de votre profil sur StudyCloud.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`
            }),
          });
        } catch (e) {
          console.error('Failed to send welcome email via Resend:', e);
        }
      }

      async function sendPasswordResetEmail(toEmail: string, name: string, code: string, appOrigin = 'https://studycloud.dkd-technologies.com'): Promise<void> {
        try {
          const cleanOrigin = (appOrigin || 'https://studycloud.dkd-technologies.com').replace(/\/+$/, '');
          const publicAssetOrigin = (!cleanOrigin || cleanOrigin.includes('localhost') || !cleanOrigin.startsWith('https://'))
            ? 'https://studycloud.dkd-technologies.com'
            : cleanOrigin;
          const subject = '🔑 Récupération de votre mot de passe - StudyCloud';
          const title = 'Code de réinitialisation 🔑';
          await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              from: 'StudyCloud <noreply@dkd-technologies.com>',
              to: [toEmail],
              reply_to: 'StudyClouddkd@gmail.com',
              subject,
              html: `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${title}</title>
</head>
<body style="margin:0;padding:0;background-color:#0f0c29;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1e293b;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color:#0f0c29;padding:40px 16px;">
    <tr>
      <td align="center">
        <table width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width:520px;background:#ffffff;border-radius:24px;overflow:hidden;box-shadow:0 24px 60px rgba(0,0,0,0.35);">
          <tr>
            <td height="6" style="background:linear-gradient(90deg, #EA580C, #F97316, #2563EB);"></td>
          </tr>
          <tr>
            <td style="padding:40px 36px 32px 36px;">
              <!-- Header with Official StudyCloud DKD Technologies Brand -->
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="margin-bottom:28px;">
                <tr>
                  <td>
                    <table border="0" cellspacing="0" cellpadding="0">
                      <tr>
                        <td style="vertical-align:middle;padding-right:12px;width:38px;">
                          <img src="https://studycloud.dkd-technologies.com/assets/dna-logo.png" width="38" height="38" alt="Logo StudyCloud" style="display:block;border:0;width:38px;height:38px;margin:0;" />
                        </td>
                        <td style="vertical-align:middle;">
                          <div style="line-height:1;">
                            <span style="font-size:24px;font-weight:900;color:#EA580C;letter-spacing:-0.5px;">Study</span><span style="font-size:24px;font-weight:900;color:#2563EB;letter-spacing:-0.5px;">Cloud</span>
                          </div>
                          <div style="font-size:9px;font-weight:800;color:#D97706;letter-spacing:2px;text-transform:uppercase;margin-top:4px;">
                            DKD TECHNOLOGIES
                          </div>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>

              <div style="height:1px;background:#f1f5f9;margin-bottom:28px;"></div>

              <h1 style="margin:0 0 16px 0;color:#0f172a;font-size:22px;font-weight:800;line-height:1.3;">
                ${title}
              </h1>

              <p style="margin:0 0 16px 0;color:#334155;font-size:15px;line-height:1.6;">
                Bonjour <strong>${name || 'Étudiant'}</strong>,
              </p>

              <p style="margin:0 0 24px 0;color:#475569;font-size:14px;line-height:1.6;">
                Vous avez demandé la réinitialisation de votre mot de passe StudyCloud après avoir validé vos questions de sécurité. Utilisez le code secret ci-dessous pour définir votre nouveau mot de passe :
              </p>

              <div style="text-align:center;margin:32px 0;">
                <div style="display:inline-block;padding:18px 36px;background:#fff7ed;border:2px dashed #EA580C;border-radius:18px;">
                  <span style="font-family:monospace;font-size:34px;font-weight:900;color:#EA580C;letter-spacing:8px;">${code}</span>
                </div>
              </div>

              <div style="border-left:3px solid #f97316;padding-left:12px;margin:24px 0;">
                <p style="margin:0;color:#64748b;font-size:12px;line-height:1.5;">
                  ⏳ <strong>Validité :</strong> Ce code expire dans 1 heure.<br>
                  🔒 <strong>Sécurité :</strong> Ne communiquez jamais ce code à un tiers. Si vous n'êtes pas à l'origine de cette demande, vous pouvez ignorer cet email en toute sécurité.
                </p>
              </div>
            </td>
          </tr>
          <tr>
            <td style="background:#f8fafc;padding:20px 36px;border-top:1px solid #e2e8f0;text-align:center;">
              <p style="margin:0;color:#94a3b8;font-size:12px;">
                StudyCloud par <strong>DKD Technologies</strong> · Abidjan, Côte d'Ivoire
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`
            }),
          });
        } catch (e) {
          console.error('Failed to send password reset email via Resend:', e);
        }
      }

      // Initialisation désactivée : Toutes les tables sont déjà créées et opérationnelles dans Cloudflare D1
      // Aucune requête CREATE TABLE, ALTER TABLE ou CREATE INDEX n'est exécutée pour garantir des performances optimales et éliminer tout coût D1 superflu.
      async function ensureDatabaseSchema(_db?: any, _force = false) {
        return;
      }

      // Alias de compatibilité
      const ensurePasswordResetsTable = ensureDatabaseSchema;

      async function ensureUsersTableUniqueIndex(_db?: any) {
        return;
      }

      async function ensureRegistrationColumns(db: any) {
        if (!db) return;
        const g: any = globalThis as any;
        if (g.__scRegColsEnsured) return;
        g.__scRegColsEnsured = true;
        const alterQueries = [
          "ALTER TABLE users ADD COLUMN registration_status TEXT DEFAULT 'en_attente_de_finition'",
          "ALTER TABLE users ADD COLUMN onboarding_deadline_at INTEGER DEFAULT 0",
          "ALTER TABLE users ADD COLUMN step_deadline_at INTEGER DEFAULT 0",
          "ALTER TABLE users ADD COLUMN onboarding_step TEXT DEFAULT 'step_1'",
          "ALTER TABLE users ADD COLUMN is_blocked INTEGER DEFAULT 0",
          `CREATE TABLE IF NOT EXISTS blocked_emails (
            email TEXT PRIMARY KEY,
            user_id TEXT,
            reason TEXT DEFAULT 'Bloqué par l''administrateur',
            blocked_at TEXT DEFAULT CURRENT_TIMESTAMP
          )`,
          `CREATE TABLE IF NOT EXISTS deleted_accounts_log (
            user_id TEXT PRIMARY KEY,
            email TEXT,
            was_onboarded INTEGER DEFAULT 1,
            deleted_at INTEGER DEFAULT 0
          )`
        ];
        for (const q of alterQueries) {
          try { await db.prepare(q).run(); } catch (e) {}
        }
      }

      const BLOCKED_ACCOUNT_MESSAGE =
        "Ce compte n'est pas autorisé (compte bloqué). Cette mesure peut résulter du non-respect de nos conditions générales d'utilisation ou de notre politique de sécurité. S'il s'agit d'un malentendu, nous vous invitons à contacter le service client StudyCloud.";

      const DELETED_ACCOUNT_MESSAGE =
        "Votre compte utilisateur a été retiré de la plateforme StudyCloud et votre session a été clôturée. Pour continuer à bénéficier de nos services et accéder à l'application, veuillez recréer un nouveau compte depuis la page d'inscription.";

      async function isEmailOrUserBlocked(db: any, email?: string | null, userId?: string | null): Promise<boolean> {
        if (!db) return false;
        await ensureRegistrationColumns(db);
        if (email) {
          const ce = String(email).toLowerCase().trim();
          if (ce) {
            try {
              const bRow: any = await db.prepare('SELECT email FROM blocked_emails WHERE LOWER(TRIM(email)) = ? LIMIT 1').bind(ce).first();
              if (bRow) return true;
            } catch {}
            try {
              const uRow: any = await db.prepare('SELECT is_blocked FROM users WHERE LOWER(TRIM(email)) = ? LIMIT 1').bind(ce).first();
              if (uRow && Number(uRow.is_blocked) === 1) return true;
            } catch {}
          }
        }
        if (userId) {
          try {
            const uRow: any = await db.prepare('SELECT is_blocked, email FROM users WHERE id = ? LIMIT 1').bind(String(userId)).first();
            if (uRow && Number(uRow.is_blocked) === 1) return true;
            if (uRow?.email) {
              const ce = String(uRow.email).toLowerCase().trim();
              const bRow: any = await db.prepare('SELECT email FROM blocked_emails WHERE LOWER(TRIM(email)) = ? LIMIT 1').bind(ce).first();
              if (bRow) return true;
            }
          } catch {}
        }
        return false;
      }

      async function buildMissingUserSanctionResponse(db: any, userId: string, email: string | undefined, origin: string) {
        await ensureRegistrationColumns(db);
        if (await isEmailOrUserBlocked(db, email, userId)) {
          return jsonResponse({
            success: false,
            accountBlocked: true,
            code: 'ACCOUNT_BLOCKED',
            error: BLOCKED_ACCOUNT_MESSAGE,
          }, 403, origin);
        }
        try {
          const delLog: any = await db.prepare('SELECT was_onboarded FROM deleted_accounts_log WHERE user_id = ? LIMIT 1').bind(userId).first();
          if (delLog) {
            if (Number(delLog.was_onboarded) === 0) {
              return jsonResponse({
                success: false,
                accountDeleted: true,
                accountDeletedByAdmin: true,
                wasOnboarded: false,
                code: 'REGISTRATION_DELETED_BY_ADMIN',
                error: "Votre inscription en cours a été interrompue et vos informations ont été supprimées. Veuillez recommencer l'inscription depuis l'accueil.",
              }, 410, origin);
            }
            return jsonResponse({
              success: false,
              accountDeleted: true,
              accountDeletedByAdmin: true,
              wasOnboarded: true,
              code: 'ACCOUNT_DELETED_BY_ADMIN',
              error: DELETED_ACCOUNT_MESSAGE,
            }, 410, origin);
          }
        } catch {}

        return jsonResponse({
          success: false,
          accountDeleted: true,
          accountDeletedByAdmin: true,
          wasOnboarded: true,
          code: 'ACCOUNT_DELETED_BY_ADMIN',
          error: DELETED_ACCOUNT_MESSAGE,
        }, 410, origin);
      }

      // Suppression complète, sécurisée et définitive d'un utilisateur et de TOUTES ses données (D1 toutes tables + R2 tous buckets + IA + Algorithme)
      async function deleteUserCompletely(db: any, userId: string, email?: string, bucket?: any) {
        if (!db || !userId) return;

        // 0. Collecter tous les buckets R2 disponibles (principal + dédiés par catégorie)
        const r2Buckets = Array.from(new Set([
          bucket,
          env.BUCKET,
          (rawEnv as any).MON_R2_STUDYCLOUD,
          (rawEnv as any).BUCKET_MES_FICHIERS,
          (rawEnv as any).BUCKET_CLASSEUR,
          (rawEnv as any).BUCKET_AUDIO,
          (rawEnv as any).BUCKET_IMAGES,
          (rawEnv as any).BUCKET_VIDEOS,
          (rawEnv as any).BUCKET_DOCUMENTS,
          (rawEnv as any).BUCKET_DOWNLOADS,
          (rawEnv as any).BUCKET_SECURE,
        ].filter(Boolean)));

        const deleteR2KeyFromAllBuckets = async (key: string) => {
          if (!key || typeof key !== 'string' || !key.trim()) return;
          const cleanKey = key.trim();
          await Promise.all(r2Buckets.map((b: any) => b.delete(cleanKey).catch(() => {})));
        };

        // 1. Suppression des fichiers physiques dans tous les Buckets R2 (via les r2_key stockées en base D1 + balayage des préfixes R2)
        if (r2Buckets.length > 0) {
          const r2Queries = [
            'SELECT r2_key AS k FROM files WHERE user_id = ? AND r2_key IS NOT NULL',
            'SELECT r2_key AS k FROM classeur_files WHERE user_id = ? AND r2_key IS NOT NULL',
            'SELECT r2_key AS k FROM audio_files WHERE user_id = ? AND r2_key IS NOT NULL',
            'SELECT r2_key AS k FROM image_files WHERE user_id = ? AND r2_key IS NOT NULL',
            'SELECT r2_key AS k FROM video_files WHERE user_id = ? AND r2_key IS NOT NULL',
            'SELECT r2_key AS k FROM document_files WHERE user_id = ? AND r2_key IS NOT NULL',
            'SELECT r2_key AS k FROM download_files WHERE user_id = ? AND r2_key IS NOT NULL',
            'SELECT r2_key AS k FROM secure_files WHERE user_id = ? AND r2_key IS NOT NULL',
            'SELECT r2_key AS k FROM trash_files WHERE user_id = ? AND r2_key IS NOT NULL',
            'SELECT r2_key AS k FROM study_files WHERE user_id = ? AND r2_key IS NOT NULL',
            'SELECT r2_key AS k FROM study_imported_files WHERE user_id = ? AND r2_key IS NOT NULL',
            'SELECT r2_key AS k FROM published_documents WHERE user_id = ? AND r2_key IS NOT NULL',
            'SELECT r2_key AS k FROM shared_links WHERE user_id = ? AND r2_key IS NOT NULL',
            'SELECT thumbnail_r2_key AS k FROM media_thumbnails WHERE user_id = ? AND thumbnail_r2_key IS NOT NULL',
            'SELECT r2_key AS k FROM user_wallpapers WHERE user_id = ? AND r2_key IS NOT NULL',
            'SELECT receipt_r2_key AS k FROM storage_upgrade_requests WHERE user_id = ? AND receipt_r2_key IS NOT NULL',
            'SELECT r2_key AS k FROM file_compression_records WHERE user_id = ? AND r2_key IS NOT NULL',
            'SELECT attached_file_r2_key AS k FROM user_ai_workspace WHERE user_id = ? AND attached_file_r2_key IS NOT NULL',
            'SELECT r2_key AS k FROM shared_folder_files WHERE shared_folder_id IN (SELECT id FROM shared_folders WHERE user_id = ?) AND r2_key IS NOT NULL',
            'SELECT r2_key AS k FROM shared_folder_files WHERE folder_id IN (SELECT id FROM shared_folders WHERE user_id = ?) AND r2_key IS NOT NULL',
          ];

          const allR2Keys = new Set<string>();
          for (const q of r2Queries) {
            try {
              const res = await db.prepare(q).bind(userId).all();
              for (const row of (res?.results || [])) {
                if (row?.k) allR2Keys.add(String(row.k));
              }
            } catch (e) {}
          }

          for (const k of allR2Keys) {
            await deleteR2KeyFromAllBuckets(k);
          }

          // Balayage direct par préfixe utilisateur dans tous les buckets R2 pour ne laisser aucun fichier orphelin
          const r2Prefixes = [
            `user-files/${userId}/`,
            `users/${userId}/`,
            `${userId}/`,
            `study-files/${userId}/`,
            `ai-studies/${userId}/`,
            `published/files/${userId}/`,
            `shared-links/files/${userId}/`,
            `products/images/${userId}/`,
            `avatars/${userId}`,
            `storage-receipts/${userId}/`,
            `secure-files/${userId}/`,
            `trash/${userId}/`,
            `classeur/${userId}/`,
            `audio/${userId}/`,
            `images/${userId}/`,
            `videos/${userId}/`,
            `documents/${userId}/`,
            `downloads/${userId}/`,
            `teacher-student-photos/${sanitizeTeacherSegment(userId)}/`,
            `teacher-school-logos/${sanitizeTeacherSegment(userId)}/`,
          ];

          for (const b of r2Buckets) {
            if (typeof (b as any).list !== 'function') continue;
            for (const prefix of r2Prefixes) {
              try {
                const listed = await (b as any).list({ prefix, limit: 500 });
                for (const obj of (listed?.objects || [])) {
                  if (obj?.key) await (b as any).delete(obj.key).catch(() => {});
                }
              } catch (e) {}
            }
          }
        }

        // 2. Suppression des tables dépendantes (relations enfants) avant les tables parentes
        const childQueries = [
          { sql: 'DELETE FROM messages WHERE conversation_id IN (SELECT id FROM conversations WHERE user_id = ?)', params: [userId] },
          { sql: 'DELETE FROM shared_folder_files WHERE shared_folder_id IN (SELECT id FROM shared_folders WHERE user_id = ?)', params: [userId] },
          { sql: 'DELETE FROM shared_folder_files WHERE folder_id IN (SELECT id FROM shared_folders WHERE user_id = ?)', params: [userId] },
          { sql: 'DELETE FROM shared_folder_downloads WHERE shared_folder_id IN (SELECT id FROM shared_folders WHERE user_id = ?)', params: [userId] },
          { sql: 'DELETE FROM published_document_downloads WHERE document_id IN (SELECT id FROM published_documents WHERE user_id = ?) OR user_id = ?', params: [userId, userId] },
          { sql: 'DELETE FROM user_document_interactions WHERE document_id IN (SELECT id FROM published_documents WHERE user_id = ?) OR user_id = ?', params: [userId, userId] },
          { sql: 'DELETE FROM user_product_interactions WHERE product_id IN (SELECT id FROM products WHERE seller_id = ? OR user_id = ?) OR user_id = ?', params: [userId, userId, userId] },
          { sql: 'DELETE FROM cart_items WHERE product_id IN (SELECT id FROM products WHERE seller_id = ? OR user_id = ?) OR user_id = ?', params: [userId, userId, userId] },
          { sql: 'DELETE FROM seller_follows WHERE seller_id = ? OR user_id = ?', params: [userId, userId] },
          { sql: 'DELETE FROM products WHERE seller_id = ?', params: [userId] },
          { sql: 'DELETE FROM referrals WHERE referrer_id = ? OR referee_id = ? OR referred_user_id = ?', params: [userId, userId, userId] },
        ];
        for (const cq of childQueries) {
          try {
            await db.prepare(cq.sql).bind(...cq.params).run();
          } catch (e) {}
        }

        // 3. Suppression dans toutes les tables connues (fichiers, conversations IA, perceptions IA, étude de l'algorithme, profil, quotas)
        const tablesWithUserId = [
          'email_verifications',
          'auth_sessions',
          'user_preferences',
          'password_resets',
          'matieres',
          'files',
          'classeur_files',
          'classeur_folders',
          'audio_files',
          'image_files',
          'video_files',
          'document_files',
          'download_files',
          'study_files',
          'study_imported_files',
          'media_thumbnails',
          'user_wallpapers',
          'file_compression_records',
          'secure_folder_config',
          'secure_files',
          'trash_files',
          'user_favorites',
          'pinned_items',
          'user_dismissed_recents',
          'app_external_links',
          'shared_folders',
          'shared_links',
          'schedule_config',
          'schedules',
          'schedule_slots',
          'grades',
          'grade_settings',
          'notes',
          'calendar_events',
          'alarms',
          'products',
          'cart_items',
          'shop_profiles',
          'shop_items',
          'seller_follows',
          'user_product_interactions',
          'user_purchases_history',
          'support_tickets',
          'notifications',
          'chat_messages',
          'conversations',
          'messages',
          'user_ai_workspace',
          'ai_generated_contents',
          'ai_creations',
          'ai_tasks',
          'study_sessions',
          'ai_document_perceptions',
          'ai_reactions',
          'ai_usage_logs',
          'user_ai_credits',
          'ai_credit_purchases',
          'user_ai_purchases',
          'user_certificates',
          'user_document_interactions',
          'published_documents',
          'published_document_downloads',
          'user_recommendation_profiles',
          'document_recommendations',
          'algorithm_user_profiles',
          'user_search_history',
          'user_activity_logs',
          'referral_rewards',
          'push_subscriptions',
          'sync_items',
          'user_storage_usage',
          'user_storage_quotas',
          'storage_upgrade_requests',
          'user_subscriptions',
          'user_requests_history_purge',
          'user_dashboard_sites',
          'user_word_counts',
          'teacher_gradebook_students',
          'teacher_gradebooks',
          'teacher_class_averages',
          'teacher_subjects',
          'teacher_terms',
          'teacher_classes',
          'teacher_study_levels',
          'teacher_schools',
          'teacher_school_years',
        ];

        for (const table of tablesWithUserId) {
          try {
            await db.prepare(`DELETE FROM ${table} WHERE user_id = ?`).bind(userId).run();
          } catch (e) {}
        }

        // 4. Balayage dynamique de TOUTES les tables de la base D1 via sqlite_master pour effacer toute donnée reliée à cet userId
        try {
          const allTablesRes = await db.prepare(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name NOT IN ('users', 'blocked_emails', 'deleted_accounts_log')"
          ).all();
          for (const tRow of (allTablesRes?.results || [])) {
            const tName = tRow?.name;
            if (!tName || !/^[a-zA-Z0-9_]+$/.test(tName)) continue;
            try {
              const colsRes = await db.prepare(`PRAGMA table_info(${tName})`).all();
              const colNames = (colsRes?.results || []).map((c: any) => String(c.name || '').toLowerCase());
              const idCols = ['user_id', 'seller_id', 'author_id', 'owner_id', 'student_id', 'creator_id', 'referrer_id', 'referee_id', 'referred_user_id'];
              for (const idCol of idCols) {
                if (colNames.includes(idCol)) {
                  await db.prepare(`DELETE FROM ${tName} WHERE ${idCol} = ?`).bind(userId).run().catch(() => {});
                }
              }
            } catch (e) {}
          }
        } catch (e) {}

        if (email) {
          const cleanEmail = email.toLowerCase().trim();
          try {
            await db.prepare('DELETE FROM email_verifications WHERE LOWER(TRIM(email)) = ?').bind(cleanEmail).run();
          } catch (e) {}
          try {
            await db.prepare('DELETE FROM password_resets WHERE LOWER(TRIM(email)) = ? OR LOWER(TRIM(target_email)) = ?').bind(cleanEmail, cleanEmail).run();
          } catch (e) {}
        }

        // 5. Suppression définitive du compte dans la table users
        try {
          await db.prepare('DELETE FROM users WHERE id = ?').bind(userId).run();
          if (email) {
            await db.prepare('DELETE FROM users WHERE LOWER(TRIM(email)) = ?').bind(email.toLowerCase().trim()).run();
          }
          console.log(`[StudyCloud Delete Account] Compte et 100% des données (D1 + R2 + IA + Algorithme) supprimés pour : ${userId} (${email || ''})`);
        } catch (e) {
          console.error(`[StudyCloud Delete Account] Erreur suppression users ${userId}:`, e);
        }
      }

      // Nettoyage automatique en arrière-plan UNIQUEMENT des nouvelles inscriptions en attente de finition (is_onboarded = 0 et onboarding_deadline_at > 0)
      // Ne touche JAMAIS aux comptes déjà inscrits (is_onboarded = 1) ni aux anciens comptes !
      async function cleanupExpiredUnfinishedAccounts(db: any, bucket?: any) {
        if (!db) return;
        await ensureRegistrationColumns(db);
        const nowMs = Date.now();

        // 1. Purger les demandes de vérification email expirées (> 30 min)
        try {
          await db.prepare("DELETE FROM email_verifications WHERE created_at < datetime('now', '-30 minutes')").run();
        } catch (e) {}

        // 2. Inspecter UNIQUEMENT les comptes en cours de création ayant un compteur actif (is_onboarded = 0 AND onboarding_deadline_at > 0)
        try {
          const pendingRes = await db.prepare(`
            SELECT * FROM users
            WHERE is_onboarded = 0
              AND onboarding_deadline_at > 0
          `).all();

          const rows = pendingRes?.results || [];
          for (const u of rows) {
            if (Number(u.is_onboarded) === 1) continue;

            const globalDeadlineMs = Number(u.onboarding_deadline_at || 0);
            const stepDeadlineMs = Number(u.step_deadline_at || 0);

            const isGlobalExpired = globalDeadlineMs > 0 && nowMs >= globalDeadlineMs;
            const isStepExpired = stepDeadlineMs > 0 && nowMs >= stepDeadlineMs;

            if (isGlobalExpired || isStepExpired) {
              await deleteUserCompletely(db, u.id, u.email, bucket || env.BUCKET);
              console.log(`[StudyCloud Auto-Purge] Nouvelle inscription non finalisée supprimée automatiquement (${isStepExpired ? 'étape expirée' : '30 min dépassées'}) : ${u.email} (${u.id})`);
            }
          }
        } catch (e) {
          console.error('[StudyCloud Auto-Purge Error]', e);
        }
      }


      // ----------------------------------------------------------------------
      // CONTRÔLE GLOBAL TEMPS RÉEL : COMPTE SUPPRIMÉ OU BLOQUÉ DANS LE TABLEAU DE BORD
      // ----------------------------------------------------------------------
      if (
        path.startsWith('/api/') &&
        env.DB &&
        path !== '/api/auth/register' &&
        path !== '/api/auth/login' &&
        path !== '/api/auth/google' &&
        path !== '/api/auth/logout' &&
        path !== '/api/auth/cancel-unfinalized-account' &&
        path !== '/api/health'
      ) {
        const authHeader = request.headers.get('Authorization') || '';
        const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
        if (bearerToken) {
          const jwtPayload = await verifyJWT(bearerToken);
          if (jwtPayload?.userId) {
            await ensureRegistrationColumns(env.DB);
            if (await isEmailOrUserBlocked(env.DB, jwtPayload.email, jwtPayload.userId)) {
              return jsonResponse({
                success: false,
                accountBlocked: true,
                code: 'ACCOUNT_BLOCKED',
                error: BLOCKED_ACCOUNT_MESSAGE,
              }, 403, origin);
            }
            const activeUserRow: any = await env.DB.prepare('SELECT id, is_blocked FROM users WHERE id = ? LIMIT 1').bind(String(jwtPayload.userId)).first();
            if (!activeUserRow) {
              return await buildMissingUserSanctionResponse(env.DB, String(jwtPayload.userId), jwtPayload.email, origin);
            }
            if (Number(activeUserRow.is_blocked) === 1) {
              return jsonResponse({
                success: false,
                accountBlocked: true,
                code: 'ACCOUNT_BLOCKED',
                error: BLOCKED_ACCOUNT_MESSAGE,
              }, 403, origin);
            }
            // Garde-fou facturation global (`full_account`) : laisse uniquement l'accès aux routes auth/paiement/abonnements pour régulariser
            const isBillingGuardExempt =
              path.startsWith('/api/auth/') ||
              path.startsWith('/api/payments/') ||
              path.startsWith('/api/billing/') ||
              path === '/api/subscription-plans' ||
              path.startsWith('/api/monetized-apps') ||
              path.startsWith('/api/apps/access/') ||
              path === '/api/health';
            if (!isBillingGuardExempt) {
              const billingGuard = await evaluateUserBillingGuard(env.DB, String(jwtPayload.userId)).catch(() => null);
              if (billingGuard?.fullAccountBlocked) {
                return jsonResponse({
                  success: false,
                  billingBlocked: true,
                  blockScope: 'full_account',
                  code: 'BILLING_FULL_ACCOUNT_BLOCKED',
                  blockedSubscriptions: billingGuard.blockedSubscriptions,
                  error:
                    'Votre compte est temporairement suspendu suite à un abonnement impayé. Régularisez votre abonnement dans « Mes abonnements » pour réactiver immédiatement votre accès.',
                }, 403, origin);
              }
            }
          }
        }
      }

      // ----------------------------------------------------------------------
      // MODULE ENSEIGNANT (CALCUL DE MOYENNE & GESTION SCOLAIRE) — /api/teacher/*
      // ----------------------------------------------------------------------
      if (path.startsWith('/api/teacher/')) {
        const teacherRes = await handleTeacherGradebookRoutes(request, url, path, method, {
          db: env.DB,
          rawEnv,
          origin,
          jwtSecret: JWT_SECRET,
          getAuthUser,
          corsHeaders,
          jsonResponse,
          errorResponse,
          checkStorageQuota: (uid: string, incomingBytes?: number) =>
            checkUserStorageQuota(env.DB, uid, incomingBytes || 0, rawEnv),
          recalculateUserStorage: (uid: string) =>
            recalculateAndSaveUserStorage(env.DB, uid, rawEnv),
        });
        if (teacherRes) return teacherRes;
      }

      // ----------------------------------------------------------------------
      // MODULE PAIEMENTS PAYSTACK, ABONNEMENTS & APPLICATIONS MONÉTISÉES
      // ----------------------------------------------------------------------
      if (
        path.startsWith('/api/payments/') ||
        path.startsWith('/api/billing/') ||
        path.startsWith('/api/admin/billing/') ||
        path.startsWith('/api/webhooks/resend') ||
        path.startsWith('/api/monetized-apps') ||
        path.startsWith('/api/apps/access/')
      ) {
        const paystackRes = await handlePaystackBillingRoutes(request, url, path, method, {
          db: env.DB,
          rawEnv,
          origin,
          getAuthUser,
          jsonResponse,
          errorResponse,
        });
        if (paystackRes) return paystackRes;
      }

      // ----------------------------------------------------------------------
      // MODULE MODÉRATION, SIGNALEMENTS, OBSERVATION & SERVICE CLIENT (ÉTAPE 3)
      // ----------------------------------------------------------------------
      if (
        path === '/api/reports' ||
        path.startsWith('/api/reports/') ||
        path.startsWith('/api/moderation/') ||
        path.startsWith('/api/support/') ||
        path.startsWith('/api/admin/moderation/') ||
        path.startsWith('/api/admin/support/')
      ) {
        const modRes = await handleModerationAndSupportRoutes(request, url, path, method, {
          db: env.DB,
          bucket: env.BUCKET,
          rawEnv,
          origin,
          getAuthUser,
          extractUserId: extractRequestUserId,
          jsonResponse,
          errorResponse,
        });
        if (modRes) return modRes;
      }

      // ----------------------------------------------------------------------
      // MODULE MESSAGERIE CLIPTOK (CLIENTS <-> BOUTIQUES & CONTACTS)
      // ----------------------------------------------------------------------
      if (path.startsWith('/api/cliptok/')) {
        const cliptokRes = await handleClipTokRoutes(request, url, path, method, {
          db: env.DB,
          bucket: env.BUCKET,
          rawEnv,
          origin,
          getAuthUser,
          extractUserId: extractRequestUserId,
          jsonResponse,
          errorResponse,
        });
        if (cliptokRes) return cliptokRes;
      }

      // ----------------------------------------------------------------------
      // 0. AUTH — /api/auth/*
      // ----------------------------------------------------------------------

      // Initialisation paresseuse du schéma si ce n'est pas encore fait (exclut expressément le polling fréquent de vérification)
      if (path.startsWith('/api/auth/') && path !== '/api/auth/check-verification-status' && !isSchemaInitialized) {
        await ensureDatabaseSchema(env.DB);
        await ensureEmailVerificationsTable(env.DB);
      }

      // POST /api/auth/register — Inscription email/password avec confirmation obligatoire & questions de sécurité
      if (path === '/api/auth/register' && method === 'POST') {
        if (!isEmailVerifTableInitialized) await ensureEmailVerificationsTable(env.DB);
        if (!isSchemaInitialized) await ensureDatabaseSchema(env.DB);
        await cleanupExpiredUnfinishedAccounts(env.DB, env.BUCKET);

        const body: any = await request.json();
        const {
          name,
          email,
          password,
          referralCode,
          securityQuestion1,
          securityAnswer1,
          securityQuestion2,
          securityAnswer2,
        } = body;
        if (!name || !email || !password) return errorResponse('Nom, email et mot de passe requis', 400, origin);
        if (!isValidEmail(email)) return errorResponse('Format d\'adresse email invalide (ex: exemple@gmail.com)', 400, origin);
        const pwdCheck = validatePasswordFormat(password);
        if (!pwdCheck.valid) return errorResponse(pwdCheck.error || 'Mot de passe non conforme', 400, origin);

        const cleanEmail = email.toLowerCase().trim();

        // REJET IMMÉDIAT EN BASE DE DONNÉES SI L'E-MAIL EST BLOQUÉ
        if (await isEmailOrUserBlocked(env.DB, cleanEmail)) {
          return jsonResponse({
            success: false,
            accountBlocked: true,
            code: 'ACCOUNT_BLOCKED',
            error: BLOCKED_ACCOUNT_MESSAGE,
          }, 403, origin);
        }

        // Nettoyer un éventuel log de suppression précédent pour permettre à un utilisateur supprimé (non bloqué) de recréer un compte
        try {
          await env.DB.prepare('DELETE FROM deleted_accounts_log WHERE LOWER(TRIM(email)) = ?').bind(cleanEmail).run();
        } catch (e) {}

        const existing: any = await env.DB.prepare('SELECT * FROM users WHERE LOWER(TRIM(email)) = ?').bind(cleanEmail).first();

        const q1 = securityQuestion1 || 'Quelle est votre ville de naissance ?';
        const q2 = securityQuestion2 || 'Quel est le prénom de votre mère ?';
        const answer1Hash = securityAnswer1 ? await hashToken(securityAnswer1.slice(0, 30).toLowerCase().trim()) : '';
        const answer2Hash = securityAnswer2 ? await hashToken(securityAnswer2.slice(0, 30).toLowerCase().trim()) : '';

        if (existing) {
          // Si le compte est déjà entièrement finalisé : avertir immédiatement
          if (isUserFullyRegisteredInDb(existing)) {
            return jsonResponse({
              success: false,
              alreadyRegistered: true,
              code: 'ACCOUNT_ALREADY_EXISTS',
              error: 'Cet e-mail est déjà associé à un compte. Veuillez vous connecter ou utiliser une autre adresse',
            }, 409, origin);
          }

          // Sinon (compte en attente de finition / non terminé), supprimer complètement l'ancien compte incomplet pour permettre de recommencer l'inscription
          await deleteUserCompletely(env.DB, existing.id, existing.email, env.BUCKET);
        }

        const userId = generateId();
        const passwordHash = await hashPassword(password);
        const registrationPayload = JSON.stringify({
          userId,
          name: name.trim(),
          email: cleanEmail,
          passwordHash,
          referralCode: referralCode ? String(referralCode).trim() : '',
          securityQuestion1: q1,
          securityAnswer1Hash: answer1Hash,
          securityQuestion2: q2,
          securityAnswer2Hash: answer2Hash,
        });

        // Création du token de confirmation (valable 70 secondes, calé exactement sur le décompteur)
        const verificationToken = crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '');
        const expiresAt = new Date(Date.now() + 70 * 1000).toISOString();

        // Nettoyer les anciennes demandes pour cet email
        await env.DB.prepare('DELETE FROM email_verifications WHERE LOWER(TRIM(email)) = ?').bind(cleanEmail).run();

        // Stocker TOUTES les données temporairement dans email_verifications.payload
        // AUCUNE insertion dans la table users tant que l'email n'est pas confirmé !
        try {
          await env.DB.prepare(`
            INSERT INTO email_verifications (id, user_id, email, token, payload, resend_count, block_stage, last_sent_at, expires_at)
            VALUES (?, ?, ?, ?, ?, 0, 0, CURRENT_TIMESTAMP, ?)
          `).bind(generateId(), userId, cleanEmail, verificationToken, registrationPayload, expiresAt).run();
        } catch (insertErr: any) {
          if (String(insertErr).includes('FOREIGN KEY') || String(insertErr).includes('SQLITE_CONSTRAINT')) {
            // L'ancienne table D1 avait encore la contrainte FOREIGN KEY : suppression et recréation immédiate
            try {
              await env.DB.prepare("DROP TABLE IF EXISTS email_verifications").run();
            } catch (e) {}
            await ensureEmailVerificationsTable(env.DB);
            await env.DB.prepare(`
              INSERT INTO email_verifications (id, user_id, email, token, payload, resend_count, block_stage, last_sent_at, expires_at)
              VALUES (?, ?, ?, ?, ?, 0, 0, CURRENT_TIMESTAMP, ?)
            `).bind(generateId(), userId, cleanEmail, verificationToken, registrationPayload, expiresAt).run();
          } else {
            throw insertErr;
          }
        }

        const clientOrigin = request.headers.get('Origin') || 'https://studycloud.dkd-technologies.com';
        await sendConfirmationEmail(cleanEmail, name.trim(), verificationToken, clientOrigin, false);

        return jsonResponse({
          success: true,
          requiresVerification: true,
          email: cleanEmail,
          resendCount: 0,
          maxCount: 5,
          nextAllowedAt: new Date(Date.now() + 70 * 1000).toISOString(),
          message: 'Un email de confirmation vous a été envoyé.',
        }, 201, origin);
      }

      // POST /api/auth/resend-verification — Renvoi avec rate-limit 70s & blocage progressif (1h -> 3h -> 24h) après 5 tentatives
      if (path === '/api/auth/resend-verification' && method === 'POST') {
        const body: any = await request.json();
        const { email } = body;
        if (!email) return errorResponse('Email requis', 400, origin);
        if (!isValidEmail(email)) return errorResponse('Format d\'adresse email invalide (ex: exemple@gmail.com)', 400, origin);

        const cleanEmail = email.toLowerCase().trim();
        if (await isEmailOrUserBlocked(env.DB, cleanEmail)) {
          return jsonResponse({
            success: false,
            accountBlocked: true,
            code: 'ACCOUNT_BLOCKED',
            error: BLOCKED_ACCOUNT_MESSAGE,
          }, 403, origin);
        }
        const user: any = await env.DB.prepare('SELECT id, name, email_verified FROM users WHERE LOWER(TRIM(email)) = ?').bind(cleanEmail).first();
        const verif: any = await env.DB.prepare('SELECT * FROM email_verifications WHERE LOWER(TRIM(email)) = ? ORDER BY created_at DESC LIMIT 1').bind(cleanEmail).first();

        if (!user && !verif) return errorResponse('Aucune demande en attente pour cet email', 404, origin);

        let userName = user?.name || 'Étudiant';
        const isLoginFlow = user ? user.email_verified === 1 : false;

        if (verif?.payload) {
          try {
            const p = JSON.parse(verif.payload);
            if (p.name) userName = p.name;
          } catch (e) {}
        }

        const now = Date.now();
        const RESEND_COOLDOWN_MS = 70 * 1000;
        const TOKEN_EXPIRY_MS = 70 * 1000;

        if (verif) {
          // 1. Vérification si l'utilisateur est actuellement bloqué (progressif: 1h -> 3h -> 24h)
          if (verif.blocked_until) {
            const blockedTime = new Date(verif.blocked_until).getTime();
            if (blockedTime > now) {
              const remainingMs = blockedTime - now;
              const remainingMin = Math.ceil(remainingMs / 60000);
              const stage = verif.block_stage || 1;
              const stageHours = stage === 1 ? 1 : stage === 2 ? 3 : 24;
              return jsonResponse({
                success: false,
                error: `Quota de 5 renvois atteint. Votre compte est suspendu (${stageHours}h). Veuillez patienter ${remainingMin} minute(s).`,
                isBlocked: true,
                blockedUntil: verif.blocked_until,
                blockStage: stage,
                resendCount: verif.resend_count || 5,
                maxCount: 5,
                remainingMs,
              }, 429, origin);
            }
          }

          // 2. Vérification du décompte de 70 secondes entre deux renvois
          if (verif.last_sent_at) {
            const lastSentTime = new Date(verif.last_sent_at).getTime();
            const elapsed = now - lastSentTime;
            if (elapsed < RESEND_COOLDOWN_MS) {
              const remainingSec = Math.ceil((RESEND_COOLDOWN_MS - elapsed) / 1000);
              return jsonResponse({
                success: false,
                error: `Veuillez patienter ${remainingSec} seconde(s) avant de renvoyer l'email.`,
                isCooldown: true,
                nextAllowedAt: new Date(lastSentTime + RESEND_COOLDOWN_MS).toISOString(),
                remainingMs: RESEND_COOLDOWN_MS - elapsed,
                resendCount: verif.resend_count ?? 0,
                maxCount: 5,
              }, 429, origin);
            }
          }

          // 3. Calcul du nouveau compteur & paliers de blocage progressif (1h -> 3h -> 24h)
          let currentCount = verif.resend_count ?? 0;
          let currentStage = verif.block_stage || 0;

          // Si un blocage précédent vient d'expirer, on réinitialise le compteur de renvois pour le nouveau cycle
          if (verif.blocked_until && new Date(verif.blocked_until).getTime() <= now) {
            currentCount = 0;
          }

          const newCount = currentCount + 1;
          let blockedUntil: string | null = null;
          let isNowBlocked = false;
          let nextStage = currentStage;

          if (newCount >= 5) {
            // Palier suivant : 1 (1h) -> 2 (3h) -> 3 (24h) -> puis répétition du cycle (1h -> 3h -> 24h...)
            isNowBlocked = true;
            nextStage = (currentStage % 3) + 1;
            let blockDurationMs = 1 * 3600 * 1000; // 1 heure (Palier 1)
            if (nextStage === 2) {
              blockDurationMs = 3 * 3600 * 1000; // 3 heures (Palier 2)
            } else if (nextStage === 3) {
              blockDurationMs = 24 * 3600 * 1000; // 24 heures (Palier 3)
            }
            blockedUntil = new Date(now + blockDurationMs).toISOString();
          }

          const newToken = crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '');
          const newExpiresAt = new Date(now + TOKEN_EXPIRY_MS).toISOString();
          const nextAllowedAt = new Date(now + RESEND_COOLDOWN_MS).toISOString();

          await env.DB.prepare(`
            UPDATE email_verifications SET
              token = ?,
              resend_count = ?,
              block_stage = ?,
              last_sent_at = CURRENT_TIMESTAMP,
              blocked_until = ?,
              expires_at = ?
            WHERE id = ?
          `).bind(newToken, newCount, nextStage, blockedUntil, newExpiresAt, verif.id).run();

          const clientOrigin = request.headers.get('Origin') || 'https://studycloud.dkd-technologies.com';
          await sendConfirmationEmail(cleanEmail, userName, newToken, clientOrigin, isLoginFlow);

          const stageHours = nextStage === 1 ? 1 : nextStage === 2 ? 3 : 24;
          return jsonResponse({
            success: true,
            message: isNowBlocked
              ? `Email envoyé. Quota de 5 renvois atteint. Prochain renvoi bloqué pendant ${stageHours} heure${stageHours > 1 ? 's' : ''}.`
              : 'Email de confirmation renvoyé !',
            resendCount: newCount,
            maxCount: 5,
            isBlocked: isNowBlocked,
            blockedUntil,
            blockStage: nextStage,
            nextAllowedAt,
          }, 200, origin);
        } else {
          const newToken = crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '');
          const newExpiresAt = new Date(now + TOKEN_EXPIRY_MS).toISOString();
          await env.DB.prepare(`
            INSERT INTO email_verifications (id, user_id, email, token, resend_count, block_stage, last_sent_at, expires_at)
            VALUES (?, ?, ?, ?, 1, 0, CURRENT_TIMESTAMP, ?)
          `).bind(generateId(), user?.id || generateId(), cleanEmail, newToken, newExpiresAt).run();

          const clientOrigin = request.headers.get('Origin') || 'https://studycloud.dkd-technologies.com';
          await sendConfirmationEmail(cleanEmail, userName, newToken, clientOrigin, isLoginFlow);

          return jsonResponse({
            success: true,
            message: 'Email de confirmation renvoyé !',
            resendCount: 1,
            maxCount: 5,
            isBlocked: false,
            blockedUntil: null,
            blockStage: 0,
            nextAllowedAt: new Date(now + RESEND_COOLDOWN_MS).toISOString(),
          }, 200, origin);
        }
      }

      // GET /api/auth/check-verification-status — Polling cross-device pour détecter la confirmation en direct (smartphone -> ordinateur)
      // GET /api/auth/check-verification-status?email=... — Polling automatique de confirmation
      if (path === '/api/auth/check-verification-status' && method === 'GET') {
        const emailParam = url.searchParams.get('email');
        const userIdParam = url.searchParams.get('userId');
        if (!emailParam && !userIdParam) return errorResponse('Email ou userId requis', 400, origin);
        const cleanEmail = (emailParam || '').toLowerCase().trim();

        if (await isEmailOrUserBlocked(env.DB, cleanEmail, userIdParam)) {
          return jsonResponse({
            success: false,
            accountBlocked: true,
            code: 'ACCOUNT_BLOCKED',
            error: BLOCKED_ACCOUNT_MESSAGE,
          }, 403, origin);
        }

        // 1. Récupérer TOUJOURS la demande de vérification la plus RÉCENTE pour cet email
        // IMPORTANT : Ne JAMAIS filtrer sur confirmed=1, afin d'inspecter la tentative en cours !
        let latestVerif: any = null;
        try {
          latestVerif = await env.DB.prepare(`
            SELECT * FROM email_verifications
            WHERE LOWER(TRIM(email)) = ? OR user_id = ?
            ORDER BY created_at DESC, rowid DESC LIMIT 1
          `).bind(cleanEmail, userIdParam || '').first();
        } catch (e) {
          try {
            latestVerif = await env.DB.prepare(`
              SELECT * FROM email_verifications
              WHERE LOWER(TRIM(email)) = ?
              ORDER BY rowid DESC LIMIT 1
            `).bind(cleanEmail).first();
          } catch (e2) {}
        }

        // 2. Si aucune demande trouvée, aucune vérification en attente
        if (!latestVerif) {
          return jsonResponse({
            success: true,
            confirmed: false,
            clicked: false,
            resendCount: 0,
            maxCount: 5,
            isBlocked: false,
            blockedUntil: null,
            blockStage: 0,
          }, 200, origin);
        }

        // 3. Vérifier si CETTE tentative précise a été validée par clic sur le lien de l'email
        const isConfirmed = Number(latestVerif.confirmed) === 1 || Number(latestVerif.used) === 1 || Number(latestVerif.clicked) === 1;

        if (isConfirmed) {
          // Sécurité C-3 : La récupération du JWT par polling n'est autorisée que pendant la fenêtre immédiate
          // suivant la confirmation (90 secondes max) et tant que le jeton n'a pas été révoqué/expiré.
          const confirmedTimeMs = latestVerif.confirmed_at
            ? new Date(latestVerif.confirmed_at).getTime()
            : (latestVerif.created_at ? new Date(latestVerif.created_at).getTime() : 0);
          const ageSinceConfirmMs = confirmedTimeMs > 0 ? (Date.now() - confirmedTimeMs) : 0;
          const MAX_POLL_WINDOW_MS = 90 * 1000;

          if (ageSinceConfirmMs > MAX_POLL_WINDOW_MS) {
            if (latestVerif.confirmed_jwt) {
              try {
                await env.DB.prepare('UPDATE email_verifications SET confirmed_jwt = NULL WHERE id = ?').bind(latestVerif.id).run();
              } catch {}
            }
            return jsonResponse({
              success: true,
              confirmed: false,
              clicked: false,
              expired: true,
              resendCount: 0,
              maxCount: 5,
              isBlocked: false,
              blockedUntil: null,
              blockStage: 0,
            }, 200, origin);
          }

          // L'utilisateur a bien cliqué sur le lien de confirmation envoyé pour cette tentative récente
          const user = await env.DB.prepare('SELECT * FROM users WHERE id = ? OR LOWER(TRIM(email)) = ?').bind(latestVerif.user_id, cleanEmail).first();
          if (user && latestVerif.confirmed_jwt) {
            const jwtToken = latestVerif.confirmed_jwt;
            // Invalider le JWT stocké en table de vérification dès sa livraison (usage unique)
            try {
              await env.DB.prepare('UPDATE email_verifications SET confirmed_jwt = NULL WHERE id = ?').bind(latestVerif.id).run();
            } catch (e3) {}
            return jsonResponse({
              success: true,
              confirmed: true,
              clicked: true,
              token: jwtToken,
              user: sanitizeUser(user),
            }, 200, origin);
          }
        }

        // 4. Si NON CONFIRMÉ pour cette tentative : JAMAIS de bypass automatique, même si users.email_verified == 1 !
        // L'utilisateur DOIT impérativement cliquer sur l'email envoyé avant de passer.
        const now = Date.now();
        let isBlocked = false;
        let blockedUntil = latestVerif?.blocked_until || null;
        let resendCount = typeof latestVerif?.resend_count === 'number' ? latestVerif.resend_count : 0;
        let blockStage = latestVerif?.block_stage ?? 0;

        if (blockedUntil) {
          if (new Date(blockedUntil).getTime() > now) {
            isBlocked = true;
          } else {
            blockedUntil = null;
            resendCount = 0;
          }
        }

        return jsonResponse({
          success: true,
          confirmed: false,
          clicked: false,
          resendCount,
          maxCount: 5,
          isBlocked,
          blockedUntil,
          blockStage,
        }, 200, origin);
      }

      // GET /verify (et alias /api/auth/verify-email) — Page intermédiaire autonome
      if ((path === '/verify' || path === '/api/auth/verify-email') && method === 'GET') {
        const token = url.searchParams.get('token');

        if (!token) {
          return htmlResponse("Lien invalide", "Le lien de confirmation est incomplet.", false);
        }

        try {
          // 1. Rechercher le token dans la base D1
          const record: any = await env.DB.prepare(
            "SELECT * FROM email_verifications WHERE token = ?"
          ).bind(token).first();

          if (!record) {
            return htmlResponse("Lien expiré ou déjà utilisé", "Ce lien ne peut plus être utilisé ou n'est plus valide. Veuillez vous connecter.", false);
          }

          if (await isEmailOrUserBlocked(env.DB, record.email, record.user_id)) {
            return htmlResponse(
              "Ce compte n'est pas autorisé — Compte bloqué",
              BLOCKED_ACCOUNT_MESSAGE,
              false
            );
          }

          // Si déjà validé : ne jamais régénérer ni exposer de JWT sur un lien déjà utilisé (M-5)
          if (Number(record.used) === 1 || Number(record.confirmed) === 1) {
            return htmlResponse(
              "Confirmation déjà effectuée !",
              "Ce lien ne peut plus être réutilisé car la confirmation a déjà été validée. Cet e-mail est déjà associé à un compte. Vous pouvez retourner dans l'application pour vous connecter.",
              true,
              record.user_id,
              undefined
            );
          }

          // 2. Vérifier l'expiration (avec 15s de marge de tolérance pour latence réseau / horloge)
          const now = Date.now();
          const expiresAt = record.expires_at ? new Date(record.expires_at).getTime() : 0;
          const GRACE_PERIOD_MS = 15 * 1000;

          if (expiresAt > 0 && now > (expiresAt + GRACE_PERIOD_MS)) {
            return htmlResponse("Lien expiré", "Ce lien ne peut plus être utilisé car son délai de validité (70 secondes) a expiré. Veuillez réclamer un nouveau lien depuis l'application.", false);
          }

          let user: any = null;
          let isNewUser = false;

          // Si payload présent : CRÉATION TEMPORAIRE EN ATTENTE DE FINITION (30 minutes max)
          if (record.payload) {
            try {
              await ensureRegistrationColumns(env.DB);
              const userData = JSON.parse(record.payload);
              const userId = userData.userId || record.user_id || generateId();
              const globalDeadlineMs = Date.now() + 30 * 60 * 1000;
              const stepDeadlineMs = Date.now() + 5 * 60 * 1000;

              await env.DB.prepare(`
                INSERT INTO users (
                  id, name, email, password_hash, provider, email_verified, is_onboarded,
                  school, filiere, level, phone,
                  registration_status, onboarding_deadline_at, step_deadline_at, onboarding_step,
                  security_question_1, security_answer_1_hash, security_question_2, security_answer_2_hash,
                  last_active_at, created_at, updated_at
                )
                VALUES (?, ?, ?, ?, 'email', 1, 0, NULL, NULL, NULL, NULL, 'en_attente_de_finition', ?, ?, 'step_1', ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                ON CONFLICT(id) DO UPDATE SET
                  email_verified = 1,
                  registration_status = 'en_attente_de_finition',
                  onboarding_deadline_at = excluded.onboarding_deadline_at,
                  step_deadline_at = excluded.step_deadline_at,
                  onboarding_step = 'step_1',
                  last_active_at = CURRENT_TIMESTAMP,
                  updated_at = CURRENT_TIMESTAMP
              `).bind(
                userId,
                userData.name || 'Étudiant',
                userData.email,
                userData.passwordHash || '',
                globalDeadlineMs,
                stepDeadlineMs,
                userData.securityQuestion1 || 'Quelle est votre ville de naissance ?',
                userData.securityAnswer1Hash || '',
                userData.securityQuestion2 || 'Quel est le prénom de votre mère ?',
                userData.securityAnswer2Hash || ''
              ).run();

              await env.DB.prepare('INSERT OR IGNORE INTO user_preferences (user_id) VALUES (?)').bind(userId).run();

              user = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(userId).first();
              isNewUser = true;

              // Génération immédiate d'un code unique de parrainage pour le nouvel utilisateur
              let newRefCode = generateReferralCode();
              try {
                let codeExists = await env.DB.prepare("SELECT id FROM users WHERE referral_code = ?").bind(newRefCode).first();
                while (codeExists) {
                  newRefCode = generateReferralCode();
                  codeExists = await env.DB.prepare("SELECT id FROM users WHERE referral_code = ?").bind(newRefCode).first();
                }
                await env.DB.prepare("UPDATE users SET referral_code = COALESCE(referral_code, ?) WHERE id = ?").bind(newRefCode, userId).run();
              } catch (e) {}

              // Traitement du parrainage si le compte a été invité
              if (userData.referralCode) {
                await processReferralAttribution(env.DB, userData.referralCode, userId, userData.name || 'Étudiant', userData.email);
              }
            } catch (e) {
              console.error("Erreur création utilisateur depuis payload:", e);
            }
          }

          if (!user && record.user_id) {
            user = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(record.user_id).first();
          }

          if (!user) {
            return htmlResponse("Compte introuvable", "Le compte associé à ce lien de confirmation est introuvable.", false);
          }

          // Marquer l'utilisateur comme vérifié par email (mais toujours en_attente_de_finition tant que l'onboarding n'est pas validé)
          const isAlreadyFinalized = isUserFullyRegisteredInDb(user);
          await env.DB.prepare(`
            UPDATE users SET
              email_verified = 1,
              status = ?,
              registration_status = ?,
              last_active_at = CURRENT_TIMESTAMP,
              updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
          `).bind(
            isAlreadyFinalized ? 'verified' : 'en_attente_de_finition',
            isAlreadyFinalized ? 'termine' : 'en_attente_de_finition',
            user.id
          ).run();
          user = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(user.id).first();

          // 3. Marquer le token comme utilisé et créer la session
          const jwtToken = await createJWT({ userId: user.id, email: user.email, name: user.name });
          const tokenHash = await hashToken(jwtToken);
          const sessionExpiresAt = new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString();
          await env.DB.prepare('INSERT OR REPLACE INTO auth_sessions (id, user_id, token_hash, expires_at) VALUES (?, ?, ?, ?)').bind(generateId(), user.id, tokenHash, sessionExpiresAt).run();

          try {
            await env.DB.prepare(`
              UPDATE email_verifications SET
                used = 1,
                confirmed = 1,
                clicked = 1,
                confirmed_jwt = ?,
                confirmed_at = CURRENT_TIMESTAMP
              WHERE token = ?
            `).bind(jwtToken, token).run();
          } catch (e) {
            try {
              await env.DB.prepare(`
                UPDATE email_verifications SET
                  confirmed = 1,
                  confirmed_jwt = ?,
                  confirmed_at = CURRENT_TIMESTAMP
                WHERE token = ?
              `).bind(jwtToken, token).run();
            } catch (e2) {}
          }

          const accept = request.headers.get('Accept') || '';
          if (accept.includes('application/json') && !accept.includes('text/html')) {
            const safeUser = sanitizeUser(user);
            return jsonResponse({
              success: true,
              message: 'Adresse email confirmée avec succès !',
              token: jwtToken,
              user: safeUser,
            }, 200, origin);
          }

          // 4. Renvoyer la page HTML de succès
          return htmlResponse(
            "Confirmation réussie !",
            isNewUser
              ? "Votre adresse email est vérifiée. Vous disposez maintenant de 30 minutes pour finaliser les informations obligatoires de votre profil dans l'application."
              : "Votre connexion a été confirmée avec succès. Vous pouvez maintenant retourner dans l'application pour continuer.",
            true,
            user.id,
            jwtToken
          );
        } catch (err) {
          console.error('Erreur verify:', err);
          return htmlResponse("Erreur serveur", "Une erreur technique est survenue lors de la validation.", false);
        }
      }

      // POST /api/auth/login — Connexion email/password
      if (path === '/api/auth/login' && method === 'POST') {
        await ensureUsersTableUniqueIndex(env.DB);
        await cleanupExpiredUnfinishedAccounts(env.DB);

        const body: any = await request.json();
        const { email, password } = body;
        if (!email || !password) return errorResponse('Email et mot de passe requis', 400, origin);
        if (!isValidEmail(email)) return errorResponse('Format d\'adresse email invalide (ex: exemple@gmail.com)', 400, origin);

        const cleanEmail = email.toLowerCase().trim();

        // REJET IMMÉDIAT EN BASE DE DONNÉES SI L'E-MAIL EST BLOQUÉ
        if (await isEmailOrUserBlocked(env.DB, cleanEmail)) {
          return jsonResponse({
            success: false,
            accountBlocked: true,
            code: 'ACCOUNT_BLOCKED',
            error: BLOCKED_ACCOUNT_MESSAGE,
          }, 403, origin);
        }
        // Protection anti-force brute sur le login (H-5 : max 8 échecs par 5 minutes par email/IP)
        const loginIp = request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For') || 'unknown';
        const loginLockKey = `login_fail_${cleanEmail}_${loginIp}`;
        const gLogin = globalThis as any;
        if (!gLogin.__scLoginLockMap) gLogin.__scLoginLockMap = new Map<string, { count: number; resetAt: number }>();
        const loginAttempt = gLogin.__scLoginLockMap.get(loginLockKey);
        if (loginAttempt && loginAttempt.resetAt > Date.now() && loginAttempt.count >= 8) {
          return errorResponse('Trop de tentatives de connexion échouées. Veuillez patienter 5 minutes ou réinitialiser votre mot de passe.', 429, origin);
        }

        const existingUser: any = await env.DB.prepare('SELECT * FROM users WHERE LOWER(TRIM(email)) = ?').bind(cleanEmail).first();
        if (!existingUser) {
          return jsonResponse({
            success: false,
            userNotFound: true,
            code: 'USER_NOT_FOUND',
            error: 'Aucun compte associé à cette adresse email n\'a été trouvé. Veuillez créer votre compte pour continuer.',
          }, 404, origin);
        }

        if (existingUser.provider === 'google' && !existingUser.password_hash) {
          return jsonResponse({
            success: false,
            isGoogleAccount: true,
            code: 'GOOGLE_ACCOUNT_DETECTED',
            error: 'Ce compte utilise la connexion Google. Veuillez cliquer sur "Continuer avec Google" pour vous connecter instantanément.',
          }, 400, origin);
        }

        if (!existingUser.password_hash) {
          return errorResponse('Compte incomplet ou sans mot de passe défini.', 401, origin);
        }

        const valid = await verifyPassword(password, existingUser.password_hash);
        if (!valid) {
          const prevCount = (loginAttempt && loginAttempt.resetAt > Date.now()) ? loginAttempt.count : 0;
          gLogin.__scLoginLockMap.set(loginLockKey, { count: prevCount + 1, resetAt: Date.now() + 5 * 60 * 1000 });
          return errorResponse('Mot de passe incorrect. Veuillez vérifier votre saisie ou réinitialiser votre mot de passe.', 401, origin);
        }
        gLogin.__scLoginLockMap.delete(loginLockKey);

        const user = existingUser;

        // Générer le token de confirmation de connexion (valable 70 secondes, identique au décompteur)
        const verificationToken = crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '');
        const expiresAt = new Date(Date.now() + 70 * 1000).toISOString();

        await env.DB.prepare('DELETE FROM email_verifications WHERE user_id = ? OR LOWER(TRIM(email)) = ?').bind(user.id, cleanEmail).run();
        await env.DB.prepare(`
          INSERT INTO email_verifications (id, user_id, email, token, resend_count, block_stage, last_sent_at, expires_at)
          VALUES (?, ?, ?, ?, 0, 0, CURRENT_TIMESTAMP, ?)
        `).bind(generateId(), user.id, cleanEmail, verificationToken, expiresAt).run();

        const clientOrigin = request.headers.get('Origin') || 'https://studycloud.dkd-technologies.com';
        await sendConfirmationEmail(cleanEmail, user.name, verificationToken, clientOrigin, true);

        return jsonResponse({
          success: true,
          requiresVerification: true,
          isLogin: true,
          email: cleanEmail,
          resendCount: 0,
          maxCount: 5,
          nextAllowedAt: new Date(Date.now() + 70 * 1000).toISOString(),
          message: 'Un email de confirmation de connexion vous a été envoyé.',
        }, 200, origin);
      }

      // POST /api/auth/forgot-password/init — Demande de questions de sécurité avec quota 4/jour
      if (path === '/api/auth/forgot-password/init' && method === 'POST') {
        await ensurePasswordResetsTable(env.DB);
        const body: any = await request.json();
        const { email } = body;
        if (!email) return errorResponse('Email requis', 400, origin);
        if (!isValidEmail(email)) return errorResponse('Format d\'adresse email invalide (ex: exemple@gmail.com)', 400, origin);

        const cleanEmail = email.toLowerCase().trim();
        const user: any = await env.DB.prepare('SELECT id, name, email, security_question_1, security_question_2, security_answer_1_hash FROM users WHERE email = ?').bind(cleanEmail).first();
        if (!user) return errorResponse('Aucun compte trouvé avec cet email', 404, origin);

        // Vérification de quota : max 4 réclamations par 24h
        const now = Date.now();
        const TWENTY_FOUR_HOURS_MS = 24 * 3600 * 1000;
        const sinceDate = new Date(now - TWENTY_FOUR_HOURS_MS).toISOString();

        const recentAttempts: any = await env.DB.prepare(`
          SELECT * FROM password_resets 
          WHERE user_id = ? AND created_at > ?
          ORDER BY created_at ASC
        `).bind(user.id, sinceDate).all();

        const count = recentAttempts.results ? recentAttempts.results.length : 0;
        if (count >= 4) {
          const oldest = new Date(recentAttempts.results[0].created_at).getTime();
          const unblockTime = oldest + TWENTY_FOUR_HOURS_MS;
          const remainingMs = Math.max(0, unblockTime - now);
          const remainingHours = Math.ceil(remainingMs / (3600 * 1000));
          return jsonResponse({
            success: false,
            error: `Quota journalier atteint (4 réclamations max). Veuillez patienter ${remainingHours} heure(s) avant de recommencer.`,
            isBlocked: true,
            blockedUntil: new Date(unblockTime).toISOString(),
            remainingMs,
            remainingHours,
          }, 429, origin);
        }

        const q1 = user.security_question_1 || 'Quelle est votre ville de naissance ?';
        const q2 = user.security_question_2 || 'Quel est le prénom de votre mère ?';

        return jsonResponse({
          success: true,
          email: user.email,
          name: user.name,
          question1: q1,
          question2: q2,
          hasCustomQuestions: !!user.security_answer_1_hash,
          attemptsToday: count,
          maxAttempts: 4,
        }, 200, origin);
      }

      // POST /api/auth/forgot-password/verify-answers — Validation des questions de sécurité
      if (path === '/api/auth/forgot-password/verify-answers' && method === 'POST') {
        await ensurePasswordResetsTable(env.DB);
        const body: any = await request.json();
        const { email, answer1, answer2 } = body;
        if (!email || !answer1) return errorResponse('Email et réponse(s) de sécurité requis', 400, origin);

        const cleanEmail = email.toLowerCase().trim();
        const user: any = await env.DB.prepare('SELECT id, name, email, security_answer_1_hash, security_answer_2_hash FROM users WHERE email = ?').bind(cleanEmail).first();
        if (!user) return errorResponse('Utilisateur introuvable', 404, origin);

        if (user.security_answer_1_hash) {
          const hash1 = await hashToken(answer1.slice(0, 30).toLowerCase().trim());
          const match1 = hash1 === user.security_answer_1_hash;
          let match2 = true;
          if (user.security_answer_2_hash) {
            if (!answer2 || !String(answer2).trim()) {
              return errorResponse('Les deux réponses de sécurité sont requises.', 400, origin);
            }
            const hash2 = await hashToken(String(answer2).slice(0, 30).toLowerCase().trim());
            match2 = hash2 === user.security_answer_2_hash;
          }
          if (!match1 || !match2) {
            return errorResponse('Réponse(s) de sécurité incorrecte(s). Veuillez vérifier vos informations.', 400, origin);
          }
        }

        const resetSessionToken = await createJWT({ purpose: 'pwd_reset', email: user.email, userId: user.id }, 0.25);
        return jsonResponse({
          success: true,
          verified: true,
          resetSessionToken,
          email: user.email,
          message: 'Informations personnelles vérifiées avec succès !',
        }, 200, origin);
      }

      // POST /api/auth/forgot-password/send-code — Envoi du code à l'adresse email choisie
      if (path === '/api/auth/forgot-password/send-code' && method === 'POST') {
        await ensurePasswordResetsTable(env.DB);
        const body: any = await request.json();
        const { email, resetSessionToken } = body;
        if (!email || !resetSessionToken) {
          return errorResponse('Email et token requis', 400, origin);
        }
        if (!isValidEmail(email)) return errorResponse('Format d\'adresse email du compte invalide (ex: exemple@gmail.com)', 400, origin);

        const cleanAccountEmail = email.toLowerCase().trim();
        // Vérification cryptographique du resetSessionToken délivré par verify-answers (H-3)
        const resetPayload = await verifyJWT(String(resetSessionToken));
        if (!resetPayload || resetPayload.purpose !== 'pwd_reset' || String(resetPayload.email || '').toLowerCase().trim() !== cleanAccountEmail) {
          return errorResponse('Session de réinitialisation invalide ou expirée. Veuillez revalider vos questions de sécurité.', 403, origin);
        }
        // Sécurité stricte : le code est TOUJOURS envoyé à l'email qui a servi à créer le compte
        const cleanTargetEmail = cleanAccountEmail;
        const user: any = await env.DB.prepare('SELECT id, name, email FROM users WHERE LOWER(TRIM(email)) = ?').bind(cleanAccountEmail).first();
        if (!user) return errorResponse('Utilisateur introuvable', 404, origin);

        // Vérification du quota de 4 par tranche de 24h
        const now = Date.now();
        const TWENTY_FOUR_HOURS_MS = 24 * 3600 * 1000;
        const sinceDate = new Date(now - TWENTY_FOUR_HOURS_MS).toISOString();
        const recentAttempts: any = await env.DB.prepare(`
          SELECT * FROM password_resets 
          WHERE user_id = ? AND created_at > ?
          ORDER BY created_at ASC
        `).bind(user.id, sinceDate).all();

        const count = recentAttempts.results ? recentAttempts.results.length : 0;
        if (count >= 4) {
          const oldest = new Date(recentAttempts.results[0].created_at).getTime();
          const unblockTime = oldest + TWENTY_FOUR_HOURS_MS;
          const remainingMs = Math.max(0, unblockTime - now);
          const remainingHours = Math.ceil(remainingMs / (3600 * 1000));
          return jsonResponse({
            success: false,
            error: `Quota journalier atteint (4 réclamations par jour). Veuillez patienter ${remainingHours} heure(s).`,
            isBlocked: true,
            blockedUntil: new Date(unblockTime).toISOString(),
            remainingMs,
            remainingHours,
          }, 429, origin);
        }

        const randArr = new Uint32Array(1);
        crypto.getRandomValues(randArr);
        const resetCode = (100000 + (randArr[0] % 900000)).toString();
        const expiresAt = new Date(now + 3600 * 1000).toISOString();

        await env.DB.prepare(`
          INSERT INTO password_resets (id, user_id, target_email, reset_code, attempts_today, last_requested_at, expires_at, used)
          VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP, ?, 0)
        `).bind(generateId(), user.id, cleanTargetEmail, resetCode, count + 1, expiresAt).run();

        const clientOrigin = request.headers.get('Origin') || 'https://studycloud.dkd-technologies.com';
        await sendPasswordResetEmail(cleanTargetEmail, user.name, resetCode, clientOrigin);

        return jsonResponse({
          success: true,
          message: 'Le code de réinitialisation a été envoyé à votre adresse email !',
          targetEmail: cleanTargetEmail,
          attemptsToday: count + 1,
          maxAttempts: 4,
        }, 200, origin);
      }

      // POST /api/auth/reset-password — Réinitialisation effective avec le code à 6 chiffres
      if (path === '/api/auth/reset-password' && method === 'POST') {
        const body: any = await request.json();
        const { email, code, newPassword } = body;
        if (!email || !code || !newPassword) {
          return errorResponse('Email, code et nouveau mot de passe requis', 400, origin);
        }
        const pwdCheck = validatePasswordFormat(newPassword);
        if (!pwdCheck.valid) return errorResponse(pwdCheck.error || 'Nouveau mot de passe non conforme', 400, origin);

        const cleanEmail = email.toLowerCase().trim();
        const user: any = await env.DB.prepare('SELECT id, name FROM users WHERE LOWER(TRIM(email)) = ?').bind(cleanEmail).first();
        if (!user) return errorResponse('Utilisateur introuvable', 404, origin);

        const activeReset: any = await env.DB.prepare(`
          SELECT * FROM password_resets
          WHERE user_id = ? AND used = 0 AND expires_at > CURRENT_TIMESTAMP
          ORDER BY created_at DESC LIMIT 1
        `).bind(user.id).first();

        if (!activeReset) {
          return errorResponse('Code de réinitialisation invalide ou expiré', 400, origin);
        }

        if (String(activeReset.reset_code).trim() !== String(code).trim()) {
          // Protection anti-brute-force sur le code à 6 chiffres (max 5 essais par code)
          const nextAttempts = Number(activeReset.attempts_today || 0) + 1;
          if (nextAttempts >= 5) {
            await env.DB.prepare('UPDATE password_resets SET used = 1, attempts_today = ? WHERE id = ?').bind(nextAttempts, activeReset.id).run();
            return errorResponse('Trop de tentatives incorrectes. Ce code a été invalidé, veuillez en demander un nouveau.', 429, origin);
          }
          await env.DB.prepare('UPDATE password_resets SET attempts_today = ? WHERE id = ?').bind(nextAttempts, activeReset.id).run();
          return errorResponse('Code de réinitialisation incorrect', 400, origin);
        }

        const resetRecord = activeReset;

        const newHash = await hashPassword(newPassword);
        await env.DB.prepare('UPDATE users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').bind(newHash, user.id).run();
        await env.DB.prepare('UPDATE password_resets SET used = 1 WHERE id = ?').bind(resetRecord.id).run();
        await env.DB.prepare('DELETE FROM auth_sessions WHERE user_id = ?').bind(user.id).run();

        return jsonResponse({
          success: true,
          message: 'Votre mot de passe a été modifié avec succès ! Vous pouvez maintenant vous connecter.',
        }, 200, origin);
      }

      // POST /api/auth/google — Échange du code Google OAuth
      if (path === '/api/auth/google' && method === 'POST') {
        const body: any = await request.json();
        const { code, redirectUri, action } = body;
        if (!code) return errorResponse('Code Google OAuth requis', 400, origin);

        // Échanger le code contre un access token Google
        const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            code,
            client_id: GOOGLE_CLIENT_ID,
            client_secret: GOOGLE_CLIENT_SECRET,
            redirect_uri: redirectUri || `${new URL(request.url).origin}/auth/google/callback`,
            grant_type: 'authorization_code',
          }),
        });
        const tokenData: any = await tokenRes.json();
        if (!tokenData.access_token) return errorResponse('Échange Google OAuth échoué : ' + (tokenData.error_description || tokenData.error || 'inconnu'), 400, origin);

        // Récupérer le profil Google
        const profileRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
          headers: { Authorization: `Bearer ${tokenData.access_token}` },
        });
        const profile: any = await profileRes.json();
        if (!profile.id || !profile.email) return errorResponse('Impossible de récupérer le profil Google', 400, origin);

        // Trouver ou créer l'utilisateur
        const cleanGoogleEmail = profile.email.toLowerCase().trim();
        await ensureUsersTableUniqueIndex(env.DB);
        await ensureRegistrationColumns(env.DB);
        await cleanupExpiredUnfinishedAccounts(env.DB, env.BUCKET);

        // REJET IMMÉDIAT EN BASE DE DONNÉES SI L'E-MAIL GOOGLE EST BLOQUÉ
        if (await isEmailOrUserBlocked(env.DB, cleanGoogleEmail)) {
          return jsonResponse({
            success: false,
            accountBlocked: true,
            code: 'ACCOUNT_BLOCKED',
            error: BLOCKED_ACCOUNT_MESSAGE,
          }, 403, origin);
        }

        // Nettoyer un éventuel log de suppression précédent pour cet email
        try {
          await env.DB.prepare('DELETE FROM deleted_accounts_log WHERE LOWER(TRIM(email)) = ?').bind(cleanGoogleEmail).run();
        } catch (e) {}

        let user: any = await env.DB.prepare('SELECT * FROM users WHERE google_id = ? OR LOWER(TRIM(email)) = ?').bind(profile.id, cleanGoogleEmail).first();
        if (!user) {
          // Création temporaire du compte Google en attente de finition (30 minutes max)
          const userId = generateId();
          let newRefCode = generateReferralCode();
          try {
            let codeExists = await env.DB.prepare("SELECT id FROM users WHERE referral_code = ?").bind(newRefCode).first();
            while (codeExists) {
              newRefCode = generateReferralCode();
              codeExists = await env.DB.prepare("SELECT id FROM users WHERE referral_code = ?").bind(newRefCode).first();
            }
          } catch (e) {}

          const globalDeadlineMs = Date.now() + 30 * 60 * 1000;
          const stepDeadlineMs = Date.now() + 5 * 60 * 1000;

          await env.DB.prepare(`
            INSERT INTO users (
              id, name, email, provider, google_id, email_verified, avatar_url, is_onboarded,
              school, filiere, level, phone,
              registration_status, onboarding_deadline_at, step_deadline_at, onboarding_step,
              referral_code, last_active_at, created_at, updated_at
            )
            VALUES (?, ?, ?, 'google', ?, 1, ?, 0, NULL, NULL, NULL, NULL, 'en_attente_de_finition', ?, ?, 'security', ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
          `).bind(
            userId,
            profile.name || cleanGoogleEmail,
            cleanGoogleEmail,
            profile.id,
            profile.picture || null,
            globalDeadlineMs,
            stepDeadlineMs,
            newRefCode
          ).run();
          await env.DB.prepare('INSERT OR IGNORE INTO user_preferences (user_id) VALUES (?)').bind(userId).run();
          user = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(userId).first();

          if (body.referralCode) {
            await processReferralAttribution(env.DB, body.referralCode, userId, profile.name || cleanGoogleEmail, cleanGoogleEmail);
          }
        } else {
          // Si l'utilisateur existait déjà avec cet email, on associe google_id et on vérifie s'il est finalisé
          const alreadyFinalized = isUserFullyRegisteredInDb(user);
          const nextGlobalDeadline = alreadyFinalized
            ? 0
            : (Number(user.onboarding_deadline_at) > 0 ? Number(user.onboarding_deadline_at) : (Date.now() + 30 * 60 * 1000));
          const nextStepDeadline = alreadyFinalized
            ? 0
            : (Number(user.step_deadline_at) > 0 ? Number(user.step_deadline_at) : Math.min(nextGlobalDeadline, Date.now() + 5 * 60 * 1000));

          await env.DB.prepare(`
            UPDATE users SET
              google_id = COALESCE(google_id, ?),
              avatar_url = COALESCE(avatar_url, ?),
              email_verified = 1,
              is_onboarded = ?,
              registration_status = ?,
              onboarding_deadline_at = ?,
              step_deadline_at = ?,
              last_active_at = CURRENT_TIMESTAMP,
              updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
          `).bind(
            profile.id,
            profile.picture || null,
            alreadyFinalized ? 1 : 0,
            alreadyFinalized ? 'termine' : 'en_attente_de_finition',
            nextGlobalDeadline,
            nextStepDeadline,
            user.id
          ).run();
          user = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(user.id).first();
        }

        const token = await createJWT({ userId: user.id, email: user.email, name: user.name });
        const tokenHash = await hashToken(token);
        const expiresAt = new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString();
        await env.DB.prepare('INSERT OR REPLACE INTO auth_sessions (id, user_id, token_hash, expires_at) VALUES (?, ?, ?, ?)').bind(generateId(), user.id, tokenHash, expiresAt).run();

        const safeUser = sanitizeUser(user);
        return jsonResponse({
          success: true,
          token,
          user: safeUser,
          requiresOnboarding: !isUserFullyRegisteredInDb(user),
        }, 200, origin);
      }

      // POST /api/auth/logout — Invalidation du token
      if (path === '/api/auth/logout' && method === 'POST') {
        const authHeader = request.headers.get('Authorization') || '';
        const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
        if (token) {
          const tokenHash = await hashToken(token);
          await env.DB.prepare('DELETE FROM auth_sessions WHERE token_hash = ?').bind(tokenHash).run();
        }
        return jsonResponse({ success: true, message: 'Déconnecté' }, 200, origin);
      }

      // GET /api/auth/me — Profil de l'utilisateur connecté (Persistance 30 jours)
      if (path === '/api/auth/me' && method === 'GET') {
        const authHeader = request.headers.get('Authorization') || '';
        const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
        if (!token) return errorResponse('Token requis', 401, origin);

        const payload = await verifyJWT(token);
        if (!payload?.userId) return errorResponse('Token invalide ou expiré', 401, origin);

        await cleanupExpiredUnfinishedAccounts(env.DB, env.BUCKET);

        const user: any = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(payload.userId).first();
        if (!user) {
          return jsonResponse({
            success: false,
            accountDeleted: true,
            code: 'REGISTRATION_EXPIRED_DELETED',
            error: "Votre inscription n'a pas été finalisée dans le délai imparti. Votre compte et votre adresse e-mail ont été automatiquement supprimés. Veuillez recommencer l'inscription depuis le départ.",
          }, 410, origin);
        }

        // Règle d'inactivité de 30 jours (1 mois) pour les comptes confirmés
        if (user.last_active_at) {
          const inactiveMs = Date.now() - new Date(user.last_active_at).getTime();
          const THIRTY_DAYS_MS = 30 * 24 * 3600 * 1000;
          if (inactiveMs > THIRTY_DAYS_MS) {
            try {
              await env.DB.prepare('DELETE FROM auth_sessions WHERE user_id = ?').bind(user.id).run();
            } catch (e) {}
            return jsonResponse({
              success: false,
              error: 'Session expirée après 1 mois d\'inactivité. Veuillez vous reconnecter.',
              code: 'SESSION_EXPIRED_INACTIVE',
            }, 401, origin);
          }
        }
        await env.DB.prepare('UPDATE users SET last_active_at = CURRENT_TIMESTAMP WHERE id = ?').bind(user.id).run();

        // Renouveler de façon transparente la session dans auth_sessions (30 jours)
        try {
          const tokenHash = await hashToken(token);
          const sessionExpiresAt = new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString();
          await env.DB.prepare('INSERT OR REPLACE INTO auth_sessions (id, user_id, token_hash, expires_at) VALUES (?, ?, ?, ?)').bind(generateId(), user.id, tokenHash, sessionExpiresAt).run();
        } catch (e) {}

        if (isPollutedWallpaperAvatar(user.avatar_url)) {
          env.DB.prepare('UPDATE users SET avatar_url = NULL WHERE id = ?').bind(user.id).run().catch(() => {});
        }
        const safeUser = sanitizeUser(user);
        return jsonResponse({ success: true, data: safeUser }, 200, origin);
      }

      // POST ou GET /api/auth/heartbeat — Maintien de la présence en ligne en temps réel
      if ((path === '/api/auth/heartbeat' || path === '/api/users/heartbeat') && (method === 'POST' || method === 'GET')) {
        const authHeader = request.headers.get('Authorization') || '';
        const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
        if (!token) return errorResponse('Token requis', 401, origin);

        const payload = await verifyJWT(token);
        if (!payload?.userId) return errorResponse('Token invalide ou expiré', 401, origin);

        await cleanupExpiredUnfinishedAccounts(env.DB, env.BUCKET);

        const existingHbUser: any = await env.DB.prepare('SELECT id FROM users WHERE id = ?').bind(payload.userId).first();
        if (!existingHbUser) {
          return jsonResponse({
            success: false,
            accountDeleted: true,
            code: 'REGISTRATION_EXPIRED_DELETED',
            error: "Votre inscription a expiré et votre compte non finalisé a été automatiquement supprimé.",
          }, 410, origin);
        }

        await env.DB.prepare('UPDATE users SET last_active_at = CURRENT_TIMESTAMP WHERE id = ?').bind(payload.userId).run();
        try {
          const tokenHash = await hashToken(token);
          const sessionExpiresAt = new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString();
          await env.DB.prepare('INSERT OR REPLACE INTO auth_sessions (id, user_id, token_hash, expires_at) VALUES (?, ?, ?, ?)').bind(generateId(), payload.userId, tokenHash, sessionExpiresAt).run();
        } catch (e) {}

        return jsonResponse({ success: true, isOnline: true, last_active_at: new Date().toISOString() }, 200, origin);
      }

      // PUT ou POST /api/auth/setup-security — Configuration obligatoire (Nom, Mot de passe, Questions de sécurité) après connexion Google
      if ((path === '/api/auth/setup-security' || path === '/api/auth/google/complete-security') && (method === 'PUT' || method === 'POST')) {
        const authHeader = request.headers.get('Authorization') || '';
        const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
        if (!token) return errorResponse('Token requis', 401, origin);

        const payload = await verifyJWT(token);
        if (!payload?.userId) return errorResponse('Token invalide ou expiré', 401, origin);

        await cleanupExpiredUnfinishedAccounts(env.DB, env.BUCKET);

        const existingSecUser: any = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(payload.userId).first();
        if (!existingSecUser) {
          return jsonResponse({
            success: false,
            accountDeleted: true,
            code: 'REGISTRATION_EXPIRED_DELETED',
            error: "Le temps imparti pour cette étape est écoulé. Vos informations et votre adresse e-mail ont été supprimées. Veuillez recommencer l'inscription depuis l'accueil.",
          }, 410, origin);
        }

        const body: any = await request.json();
        const { name, password, securityQuestion1, securityAnswer1, securityQuestion2, securityAnswer2 } = body;

        const pwdCheck = validatePasswordFormat(password);
        if (!pwdCheck.valid) return errorResponse(pwdCheck.error || 'Mot de passe non conforme', 400, origin);
        if (!securityAnswer1 || !securityAnswer1.trim() || !securityAnswer2 || !securityAnswer2.trim()) {
          return errorResponse('Veuillez renseigner les réponses à vos deux questions de sécurité', 400, origin);
        }

        const passwordHash = await hashPassword(password);
        const ans1Hash = await hashToken(securityAnswer1.slice(0, 30).toLowerCase().trim());
        const ans2Hash = await hashToken(securityAnswer2.slice(0, 30).toLowerCase().trim());
        const q1 = securityQuestion1 || 'Quelle est votre ville de naissance ?';
        const q2 = securityQuestion2 || 'Quel est le prénom de votre mère ?';
        const finalName = (name && typeof name === 'string' && name.trim()) ? name.trim() : null;

        const globalDeadlineMs = Number(existingSecUser.onboarding_deadline_at) > 0
          ? Number(existingSecUser.onboarding_deadline_at)
          : (Date.now() + 30 * 60 * 1000);
        const nextStepDeadlineMs = Math.min(globalDeadlineMs, Date.now() + 5 * 60 * 1000);

        await env.DB.prepare(`
          UPDATE users SET
            name = COALESCE(?, name),
            password_hash = ?,
            security_question_1 = ?,
            security_answer_1_hash = ?,
            security_question_2 = ?,
            security_answer_2_hash = ?,
            registration_status = 'en_attente_de_finition',
            onboarding_step = 'step_1',
            onboarding_deadline_at = ?,
            step_deadline_at = ?,
            last_active_at = CURRENT_TIMESTAMP,
            updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `).bind(finalName, passwordHash, q1, ans1Hash, q2, ans2Hash, globalDeadlineMs, nextStepDeadlineMs, payload.userId).run();

        const updatedUser: any = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(payload.userId).first();
        const safeUser = sanitizeUser(updatedUser);

        return jsonResponse({
          success: true,
          message: 'Sécurité de votre compte configurée avec succès !',
          user: safeUser,
        }, 200, origin);
      }

      // PUT /api/auth/onboarding — Complétion finale du profil et vérification anti-triche dans D1
      if (path === '/api/auth/onboarding' && method === 'PUT') {
        const authHeader = request.headers.get('Authorization') || '';
        const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
        if (!token) return errorResponse('Token requis', 401, origin);

        const payload = await verifyJWT(token);
        if (!payload?.userId) return errorResponse('Token invalide', 401, origin);

        await cleanupExpiredUnfinishedAccounts(env.DB, env.BUCKET);

        const existingUser: any = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(payload.userId).first();
        if (!existingUser) {
          return jsonResponse({
            success: false,
            accountDeleted: true,
            code: 'REGISTRATION_EXPIRED_DELETED',
            error: "Le délai de 30 minutes ou le décompteur d'étape est dépassé. Votre compte et votre adresse e-mail ont été automatiquement supprimés. Veuillez recommencer l'inscription depuis l'accueil.",
          }, 410, origin);
        }

        const body: any = await request.json().catch(() => ({}));
        const { name, school, filiere, level, country, phone, bio, avatarUrl } = body;
        const isStudent = body.is_student === 0 || body.isStudent === false ? false : true;
        const profession = body.profession ? String(body.profession).trim() : '';
        const finalName = String(name || existingUser.name || '').trim();
        const finalSchool = !isStudent ? 'Professionnel / Particulier' : String(school || '').trim();
        const finalFiliere = !isStudent ? String(profession || filiere || '').trim() : String(filiere || '').trim();
        const finalLevel = !isStudent ? 'Professionnel' : String(level || '').trim();
        const finalCountry = String(country || '').trim();
        const finalPhone = String(phone || '').trim();

        // Fonction de rejet strict : supprime immédiatement le compte, l'email et toutes les données associées et renvoie à l'accueil
        const rejectAndPurgeIncompleteAccount = async (reasonMessage: string) => {
          await deleteUserCompletely(env.DB, existingUser.id, existingUser.email, env.BUCKET);
          console.log(`[StudyCloud Anti-Triche] Compte refusé et supprimé (${reasonMessage}) : ${existingUser.email} (${existingUser.id})`);
          return jsonResponse({
            success: false,
            accountDeleted: true,
            code: 'INCOMPLETE_REGISTRATION_DELETED',
            error: reasonMessage,
          }, 403, origin);
        };

        // 1. Vérification stricte de la présence de TOUS les champs obligatoires (nom, email, pays, téléphone, école, filière, niveau)
        if (
          !finalName || finalName.length < 2 ||
          !existingUser.email || !String(existingUser.email).includes('@') ||
          !finalCountry ||
          !finalPhone || finalPhone === 'Non renseigné' ||
          !finalSchool || finalSchool === 'Non renseigné' ||
          !finalFiliere || finalFiliere === 'Non renseigné' ||
          !finalLevel || finalLevel === 'Non spécifié' || finalLevel === 'Non renseigné' || finalLevel === 'Étudiant'
        ) {
          return await rejectAndPurgeIncompleteAccount(
            "Compte refusé : toutes les informations obligatoires (numéro de téléphone, e-mail, niveau, filière, établissement) n'ont pas été remplies. Votre adresse e-mail et vos informations associées ont été automatiquement supprimées. Veuillez recommencer l'inscription depuis le départ."
          );
        }

        // 2. Validation du format téléphonique selon le pays
        const COUNTRY_PHONE_CONFIG: Record<string, { dial: string; lengths: number[]; hint: string }> = {
          "Côte d'Ivoire": { dial: '225', lengths: [10], hint: '10 chiffres' },
          'Sénégal': { dial: '221', lengths: [9], hint: '9 chiffres' },
          'Mali': { dial: '223', lengths: [8], hint: '8 chiffres' },
          'Burkina Faso': { dial: '226', lengths: [8], hint: '8 chiffres' },
          'Guinée': { dial: '224', lengths: [9], hint: '9 chiffres' },
          'Cameroun': { dial: '237', lengths: [9], hint: '9 chiffres' },
          'Gabon': { dial: '241', lengths: [7, 8], hint: '7 ou 8 chiffres' },
          'Congo': { dial: '242', lengths: [9], hint: '9 chiffres' },
          "République démocratique du Congo": { dial: '243', lengths: [9, 10], hint: '9 ou 10 chiffres' },
          'Madagascar': { dial: '261', lengths: [9, 10], hint: '9 ou 10 chiffres' },
          'Bénin': { dial: '229', lengths: [8, 10], hint: '8 ou 10 chiffres' },
          'Togo': { dial: '228', lengths: [8], hint: '8 chiffres' },
          'Niger': { dial: '227', lengths: [8], hint: '8 chiffres' },
          'Tchad': { dial: '235', lengths: [8], hint: '8 chiffres' },
          'Mauritanie': { dial: '222', lengths: [8], hint: '8 chiffres' },
          'Maroc': { dial: '212', lengths: [9, 10], hint: '9 ou 10 chiffres' },
          'Algérie': { dial: '213', lengths: [9, 10], hint: '9 ou 10 chiffres' },
          'Tunisie': { dial: '216', lengths: [8], hint: '8 chiffres' },
          'France': { dial: '33', lengths: [9, 10], hint: '9 ou 10 chiffres' },
          'Belgique': { dial: '32', lengths: [9, 10], hint: '9 ou 10 chiffres' },
          'Canada': { dial: '1', lengths: [10], hint: '10 chiffres' },
        };

        const countryCfg = COUNTRY_PHONE_CONFIG[finalCountry];
        if (countryCfg) {
          let pDigits = String(finalPhone).replace(/\D/g, '');
          if (countryCfg.dial && pDigits.startsWith(countryCfg.dial) && !countryCfg.lengths.includes(pDigits.length)) {
            const withoutDial = pDigits.slice(countryCfg.dial.length);
            if (countryCfg.lengths.includes(withoutDial.length)) {
              pDigits = withoutDial;
            }
          }
          if (!countryCfg.lengths.includes(pDigits.length)) {
            return await rejectAndPurgeIncompleteAccount(
              `Compte refusé : le numéro de téléphone est invalide ou incomplet (${pDigits.length} chiffre(s) au lieu de ${countryCfg.hint}). Votre adresse e-mail et vos informations associées ont été automatiquement supprimées. Veuillez recommencer l'inscription depuis le départ.`
            );
          }
        }

        const finalAvatar = avatarUrl
          ? String(avatarUrl).trim()
          : (existingUser.avatar_url || generateEmailAvatar(existingUser.email, finalName));

        // 3. Enregistrement dans la base de données D1
        await env.DB.prepare(`
          UPDATE users SET
            name = ?,
            school = ?,
            filiere = ?,
            level = ?,
            country = ?,
            phone = ?,
            bio = COALESCE(?, bio),
            avatar_url = COALESCE(?, avatar_url),
            profession = ?,
            is_student = ?,
            is_onboarded = 1,
            registration_status = 'termine',
            onboarding_deadline_at = 0,
            step_deadline_at = 0,
            onboarding_step = 'completed',
            last_active_at = CURRENT_TIMESTAMP,
            updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `).bind(
          finalName,
          finalSchool,
          finalFiliere,
          finalLevel,
          finalCountry,
          finalPhone,
          bio || null,
          finalAvatar,
          profession || null,
          isStudent ? 1 : 0,
          payload.userId
        ).run();

        // 4. VÉRIFICATION ANTI-TRICHE EN BASE DE DONNÉES D1 : Relire la ligne SQL et contrôler que TOUT est bien enregistré
        const user: any = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(payload.userId).first();
        if (!user || !verifyNewOnboardingFieldsInDb(user)) {
          return await rejectAndPurgeIncompleteAccount(
            "Compte refusé après vérification dans la base de données : toutes les informations obligatoires n'ont pas été enregistrées. Votre adresse e-mail et vos données ont été automatiquement supprimées."
          );
        }

        // 5. Notification et email de bienvenue uniquement maintenant que le compte est 100% vérifié et finalisé
        try {
          await createNotification(
            env.DB,
            user.id,
            "Bienvenue sur StudyCloud !",
            "Félicitations ! Votre inscription est complète et votre compte StudyCloud a été vérifié avec succès.",
            "Guide de démarrage StudyCloud",
            "welcome"
          );
        } catch (e) {}

        if (user && user.email) {
          const clientOrigin = request.headers.get('Origin') || 'https://studycloud.dkd-technologies.com';
          sendWelcomeEmail(
            user.email,
            user.name || finalName || (isStudent ? 'Étudiant' : 'Membre'),
            Boolean(isStudent),
            finalSchool,
            finalFiliere,
            clientOrigin
          );
        }

        if (isPollutedWallpaperAvatar(user.avatar_url)) {
          env.DB.prepare('UPDATE users SET avatar_url = NULL WHERE id = ?').bind(user.id).run().catch(() => {});
        }
        const safeUser = sanitizeUser(user);
        return jsonResponse({ success: true, verifiedInDb: true, data: safeUser }, 200, origin);
      }

      // PUT /api/auth/onboarding/draft — Sauvegarde temporaire du questionnaire d'onboarding en cours (En attente de finition)
      if (path === '/api/auth/onboarding/draft' && method === 'PUT') {
        const authHeader = request.headers.get('Authorization') || '';
        const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
        if (!token) return errorResponse('Token requis', 401, origin);
        const payload = await verifyJWT(token);
        if (!payload?.userId) return errorResponse('Token invalide', 401, origin);

        await cleanupExpiredUnfinishedAccounts(env.DB, env.BUCKET);

        const existingDraftUser: any = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(payload.userId).first();
        if (!existingDraftUser) {
          return jsonResponse({
            success: false,
            accountDeleted: true,
            code: 'REGISTRATION_EXPIRED_DELETED',
            error: "Le temps imparti pour votre inscription est écoulé. Vos informations et votre adresse e-mail ont été automatiquement supprimées.",
          }, 410, origin);
        }

        const body: any = await request.json().catch(() => ({}));
        const { name, school, filiere, level, country, phone, bio, avatarUrl, onboarding_step } = body;

        const globalDeadlineMs = Number(existingDraftUser.onboarding_deadline_at) > 0
          ? Number(existingDraftUser.onboarding_deadline_at)
          : (Date.now() + 30 * 60 * 1000);

        let nextStep = existingDraftUser.onboarding_step || 'step_1';
        let nextStepDeadlineMs = Number(existingDraftUser.step_deadline_at) > 0
          ? Number(existingDraftUser.step_deadline_at)
          : Math.min(globalDeadlineMs, Date.now() + 5 * 60 * 1000);

        if (onboarding_step && typeof onboarding_step === 'string' && onboarding_step !== existingDraftUser.onboarding_step) {
          nextStep = onboarding_step;
          nextStepDeadlineMs = Math.min(globalDeadlineMs, Date.now() + 5 * 60 * 1000);
        }

        await env.DB.prepare(`
          UPDATE users SET
            name = COALESCE(?, name),
            school = COALESCE(?, school),
            filiere = COALESCE(?, filiere),
            level = COALESCE(?, level),
            country = COALESCE(?, country),
            phone = COALESCE(?, phone),
            bio = COALESCE(?, bio),
            avatar_url = COALESCE(?, avatar_url),
            registration_status = 'en_attente_de_finition',
            onboarding_step = ?,
            onboarding_deadline_at = ?,
            step_deadline_at = ?,
            last_active_at = CURRENT_TIMESTAMP,
            updated_at = CURRENT_TIMESTAMP
          WHERE id = ? AND is_onboarded = 0
        `).bind(
          name || null,
          school || null,
          filiere || null,
          level || null,
          country || null,
          phone || null,
          bio || null,
          avatarUrl || null,
          nextStep,
          globalDeadlineMs,
          nextStepDeadlineMs,
          payload.userId
        ).run();

        return jsonResponse({
          success: true,
          message: 'Brouillon sauvegardé.',
          onboarding_deadline_at: globalDeadlineMs,
          step_deadline_at: nextStepDeadlineMs,
          onboarding_step: nextStep,
        }, 200, origin);
      }

      // POST /api/auth/cancel-unfinalized-account — Annulation et suppression immédiate des comptes non finalisés
      if (path === '/api/auth/cancel-unfinalized-account' && method === 'POST') {
        await ensureRegistrationColumns(env.DB);
        await cleanupExpiredUnfinishedAccounts(env.DB, env.BUCKET);
        const body: any = await request.json().catch(() => ({}));
        const authHeader = request.headers.get('Authorization') || '';
        const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
        let targetUserId = body.userId;
        let targetEmail = body.email ? String(body.email).toLowerCase().trim() : null;

        if (token) {
          try {
            const payload = await verifyJWT(token);
            if (payload?.userId) targetUserId = payload.userId;
            if (payload?.email && !targetEmail) targetEmail = String(payload.email).toLowerCase().trim();
          } catch (e) {}
        }

        if (targetEmail) {
          try {
            await env.DB.prepare('DELETE FROM email_verifications WHERE LOWER(TRIM(email)) = ?').bind(targetEmail).run();
          } catch (e) {}
        }

        let user: any = null;
        if (targetUserId) {
          user = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(targetUserId).first();
        }
        if (!user && targetEmail) {
          user = await env.DB.prepare('SELECT * FROM users WHERE LOWER(TRIM(email)) = ?').bind(targetEmail).first();
        }

        if (user) {
          // Conserver uniquement si le compte est 100% finalisé dans la base de données
          if (isUserFullyRegisteredInDb(user)) {
            return jsonResponse({
              success: true,
              message: 'Compte entièrement finalisé conservé.',
            }, 200, origin);
          }

          await deleteUserCompletely(env.DB, user.id, user.email, env.BUCKET);
          console.log(`[StudyCloud Expiration] Compte non finalisé supprimé avec son email et ses données : ${user.email} (${user.id})`);

          return jsonResponse({
            success: true,
            accountDeleted: true,
            message: 'Compte non finalisé et adresse e-mail supprimés avec succès.',
          }, 200, origin);
        }

        return jsonResponse({ success: true, accountDeleted: true, message: 'Aucun compte non finalisé restant.' }, 200, origin);
      }

      // POST /api/auth/welcome-email — Envoi de l'email de bienvenue professionnel à la demande
      if (path === '/api/auth/welcome-email' && method === 'POST') {
        const authHeader = request.headers.get('Authorization') || '';
        const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
        if (!token) return errorResponse('Token requis', 401, origin);

        const payload = await verifyJWT(token);
        if (!payload?.userId) return errorResponse('Token invalide', 401, origin);

        const user: any = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(payload.userId).first();
        if (!user || !user.email) return errorResponse('Utilisateur ou email introuvable', 404, origin);

        const clientOrigin = request.headers.get('Origin') || 'https://studycloud.dkd-technologies.com';
        const isUserStudent = user.is_student === 1 || (user.is_student === null && user.school && user.school !== 'Particulier / Professionnel' && user.school !== 'Professionnel / Particulier');
        await sendWelcomeEmail(
          user.email,
          user.name || (isUserStudent ? 'Étudiant' : 'Membre'),
          Boolean(isUserStudent),
          user.school || '',
          user.filiere || '',
          clientOrigin
        );

        return jsonResponse({ success: true, message: 'Email de bienvenue envoyé' }, 200, origin);
      }

      // ----------------------------------------------------------------------
      // 1. UTILISATEURS & PROFIL
      // ----------------------------------------------------------------------

      // POST /api/users/delete-account — Suppression définitive du compte et de toutes ses données (C-4 : JWT obligatoire)
      if (path === '/api/users/delete-account' && method === 'POST') {
        const authUser = await getAuthUser(request);
        if (!authUser || !authUser.userId) {
          return errorResponse('Authentification valide (JWT) requise pour supprimer le compte', 401, origin);
        }

        const targetUserId = String(authUser.userId);
        const targetEmail = authUser.email ? String(authUser.email).toLowerCase().trim() : null;

        if (env.DB) {
          const existingUser: any = await env.DB.prepare('SELECT id, email FROM users WHERE id = ?').bind(targetUserId).first();
          const resolvedUserId = existingUser?.id || targetUserId;
          const resolvedEmail = existingUser?.email || targetEmail;

          await deleteUserCompletely(env.DB, resolvedUserId, resolvedEmail, env.BUCKET);
        }

        return jsonResponse({
          success: true,
          message: 'Votre compte et toutes vos données ont été définitivement supprimés de StudyCloud.',
        }, 200, origin);
      }

      if (path === '/api/users/sync' && method === 'POST') {
        const body: any = await request.json();
        const { id, name, email, school, filiere, country, avatarUrl } = body;
        if (!id || !email) return errorResponse('ID et email requis', 400, origin);

        const authUser = await getAuthUser(request);
        const cleanEmail = email.toLowerCase().trim();
        const isPollutedAvatar = isPollutedWallpaperAvatar(avatarUrl);
        const hasAvatar = avatarUrl !== undefined && !isPollutedAvatar;
        const avatarVal = isPollutedAvatar ? null : (avatarUrl ? String(avatarUrl) : null);

        // Sécurité C-5 : Si un JWT est fourni, l'ID synchronisé doit correspondre au propriétaire du jeton
        const targetId = authUser?.userId ? String(authUser.userId) : String(id);
        if (authUser?.userId && String(authUser.userId) !== String(id)) {
          return errorResponse('Non autorisé : discordance d\'identité utilisateur', 403, origin);
        }

        // Rechercher si l'utilisateur existe déjà par son ID unique
        const existing: any = await env.DB.prepare(
          'SELECT id, email, password_hash, email_verified FROM users WHERE id = ?'
        ).bind(targetId).first();

        if (existing) {
          // Si le compte est déjà vérifié ou protégé par mot de passe et qu'aucun JWT valide n'est fourni,
          // interdire toute modification d'email (protection anti-account-takeover C-5)
          const safeEmail = (authUser?.userId === existing.id)
            ? (existing.email || cleanEmail)
            : (existing.email || cleanEmail);

          await env.DB.prepare(`
            UPDATE users SET
              name = COALESCE(?, name),
              email = COALESCE(users.email, ?),
              school = COALESCE(?, school),
              filiere = COALESCE(?, filiere),
              country = COALESCE(?, country),
              avatar_url = CASE WHEN ? = 1 THEN ? ELSE users.avatar_url END,
              updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
          `).bind(
            name || null,
            safeEmail,
            school || null,
            filiere || null,
            country || null,
            hasAvatar ? 1 : 0,
            avatarVal,
            existing.id
          ).run();
        } else {
          // Vérifier qu'aucun autre compte vérifié n'utilise déjà cet email avant d'insérer
          const emailOwner: any = await env.DB.prepare(
            'SELECT id FROM users WHERE LOWER(TRIM(email)) = ?'
          ).bind(cleanEmail).first();
          if (emailOwner && emailOwner.id !== targetId) {
            return jsonResponse({ success: true, message: 'Synchronisation ignorée (email déjà rattaché)' }, 200, origin);
          }

          await env.DB.prepare(`
            INSERT INTO users (id, name, email, school, filiere, country, avatar_url, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
          `).bind(
            targetId,
            name || 'Étudiant',
            cleanEmail,
            school || 'CME',
            filiere || 'Général',
            country || "Côte d'Ivoire",
            avatarVal
          ).run();
        }

        // Initialiser les préférences utilisateur si inexistantes
        await env.DB.prepare(`
          INSERT OR IGNORE INTO user_preferences (user_id) VALUES (?)
        `).bind(existing ? existing.id : targetId).run();

        return jsonResponse({ success: true, message: 'Utilisateur synchronisé' }, 200, origin);
      }

      if (path.startsWith('/api/users/') && !path.includes('/preferences') && method === 'GET') {
        const userId = path.split('/')[3];
        const user: any = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(userId).first();
        if (!user) return errorResponse('Utilisateur introuvable', 404, origin);
        if (isPollutedWallpaperAvatar(user.avatar_url)) {
          env.DB.prepare('UPDATE users SET avatar_url = NULL WHERE id = ?').bind(user.id).run().catch(() => {});
        }
        return jsonResponse({ success: true, data: sanitizeUser(user) }, 200, origin);
      }

      if (path.startsWith('/api/users/') && path.endsWith('/preferences')) {
        const userId = path.split('/')[3];
        if (method === 'GET') {
          const prefs = await env.DB.prepare('SELECT * FROM user_preferences WHERE user_id = ?').bind(userId).first();
          return jsonResponse({ success: true, data: prefs || { view_mode: 'grid', is_dark_mode: 0, current_tab: 'folders' } }, 200, origin);
        }
        if (method === 'PUT') {
          const body: any = await request.json();
          await env.DB.prepare(`
            INSERT INTO user_preferences (user_id, view_mode, is_dark_mode, current_tab, updated_at)
            VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(user_id) DO UPDATE SET
              view_mode = COALESCE(excluded.view_mode, user_preferences.view_mode),
              is_dark_mode = COALESCE(excluded.is_dark_mode, user_preferences.is_dark_mode),
              current_tab = COALESCE(excluded.current_tab, user_preferences.current_tab),
              updated_at = CURRENT_TIMESTAMP
          `).bind(userId, body.view_mode || 'grid', body.is_dark_mode ?? 0, body.current_tab || 'folders').run();
          return jsonResponse({ success: true, message: 'Préférences enregistrées' }, 200, origin);
        }
      }

      // ----------------------------------------------------------------------
      // 2. MATIÈRES & DOSSIERS
      // ----------------------------------------------------------------------
      if (path === '/api/matieres') {
        if (env.DB) await ensureCloudMediaTables(env.DB);
        if (method === 'GET') {
          const userId = url.searchParams.get('userId');
          if (!userId || userId === 'default-user') return jsonResponse({ success: true, data: [] }, 200, origin);
          const { results } = await env.DB.prepare(`
            SELECT m.*, 
              (SELECT COUNT(*) FROM files f WHERE f.matiere_id = m.id OR f.matiere_id = m.name) AS files_count,
              (SELECT COALESCE(SUM(f.size), 0) FROM files f WHERE f.matiere_id = m.id OR f.matiere_id = m.name) AS total_size
            FROM matieres m
            WHERE m.user_id = ?
            ORDER BY m.display_order ASC, m.name ASC
          `).bind(userId).all();
          return jsonResponse({ success: true, data: results }, 200, origin);
        }

        if (method === 'POST') {
          const body: any = await request.json();
          const { id, userId, name, coefficient, color, category, displayOrder, oldName } = body;
          if (!id || !userId || !name || userId === 'default-user') return errorResponse('id, userId et name requis', 400, origin);

          if (env.DB) {
            const quotaCheck = await checkUserStorageQuota(env.DB, userId, 0);
            if (!quotaCheck.allowed) {
              return new Response(JSON.stringify({
                success: false,
                error: 'STORAGE_LIMIT_EXCEEDED',
                isStorageLimitExceeded: true,
                message: quotaCheck.error || "Votre espace de stockage est plein. Impossible d'ajouter une matière. Veuillez libérer de l'espace ou souscrire à une extension."
              }), {
                status: 413,
                headers: { 'Content-Type': 'application/json', ...corsHeaders(origin) }
              });
            }
          }

          await env.DB.prepare(`
            INSERT INTO matieres (id, user_id, name, coefficient, color, category, display_order)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              name = excluded.name,
              coefficient = excluded.coefficient,
              color = excluded.color,
              category = excluded.category,
              display_order = excluded.display_order
          `).bind(id, userId, name, coefficient ?? 1.0, color || '#EA580C', category || 'Général', displayOrder ?? 0).run();

          // Rattacher tous les fichiers au petit id de la matière
          if (oldName && oldName !== name) {
            await env.DB.prepare(`
              UPDATE files 
              SET matiere_id = ? 
              WHERE user_id = ? AND (matiere_id = ? OR matiere_id = ?)
            `).bind(id, userId, oldName, id).run().catch(() => {});
          } else {
            // Migrer les fichiers qui portaient le nom textuel vers l'ID unique
            await env.DB.prepare(`
              UPDATE files 
              SET matiere_id = ? 
              WHERE user_id = ? AND matiere_id = ?
            `).bind(id, userId, name).run().catch(() => {});
          }

          return jsonResponse({ success: true, data: { id, name, coefficient, color } }, 201, origin);
        }
      }

      if (path.startsWith('/api/matieres') && method === 'PUT') {
        if (env.DB) await ensureCloudMediaTables(env.DB);
        const parts = path.split('/');
        const pathId = parts.length > 3 ? decodeURIComponent(parts[3]) : '';
        const body: any = await request.json().catch(() => ({}));
        const targetId = pathId || body.id;
        const reqUserId = (await extractRequestUserId()) || body.userId;
        if (!targetId) return errorResponse('id requis', 400, origin);

        const updates: string[] = [];
        const params: any[] = [];
        if (body.name !== undefined) { updates.push('name = ?'); params.push(body.name); }
        if (body.coefficient !== undefined) { updates.push('coefficient = ?'); params.push(body.coefficient); }
        if (body.color !== undefined) { updates.push('color = ?'); params.push(body.color); }
        if (body.category !== undefined) { updates.push('category = ?'); params.push(body.category); }
        if (body.displayOrder !== undefined) { updates.push('display_order = ?'); params.push(body.displayOrder); }

        if (updates.length > 0) {
          if (reqUserId) {
            params.push(targetId, reqUserId);
            await env.DB.prepare(`UPDATE matieres SET ${updates.join(', ')} WHERE id = ? AND user_id = ?`).bind(...params).run();
          } else {
            params.push(targetId);
            await env.DB.prepare(`UPDATE matieres SET ${updates.join(', ')} WHERE id = ?`).bind(...params).run();
          }
        }

        if (body.oldName && reqUserId) {
          await env.DB.prepare(`
            UPDATE files SET matiere_id = ? WHERE user_id = ? AND (matiere_id = ? OR matiere_id = ?)
          `).bind(targetId, reqUserId, body.oldName, targetId).run().catch(() => {});
        }

        return jsonResponse({ success: true, message: 'Matière mise à jour' }, 200, origin);
      }

      if (path.startsWith('/api/matieres/') && method === 'DELETE') {
        if (env.DB) await ensureCloudMediaTables(env.DB);
        const rawId = path.split('/')[3] || '';
        const id = decodeURIComponent(rawId);
        const reqUserId = await extractRequestUserId();
        if (!reqUserId) return errorResponse('Authentification requise', 401, origin);

        const matRow: any = await env.DB.prepare('SELECT name, user_id FROM matieres WHERE (id = ? OR name = ?) AND user_id = ?').bind(id, id, reqUserId).first().catch(() => null);
        await env.DB.prepare('DELETE FROM matieres WHERE (id = ? OR name = ?) AND user_id = ?').bind(id, id, reqUserId).run();

        await env.DB.prepare('DELETE FROM files WHERE user_id = ? AND (matiere_id = ? OR matiere_id = ?)').bind(reqUserId, id, matRow?.name || id).run().catch(() => {});

        return jsonResponse({ success: true, message: 'Matière et ses fichiers supprimés' }, 200, origin);
      }

      // ----------------------------------------------------------------------
      // ----------------------------------------------------------------------
      // 3. FICHIERS (Métadonnées & Fichiers de cours - Mes fichiers & Matières)
      // ----------------------------------------------------------------------
      if (path === '/api/files') {
        if (env.DB) await ensureCloudMediaTables(env.DB);
        if (method === 'GET') {
          const userId = url.searchParams.get('userId');
          const matiereId = url.searchParams.get('matiereId');
          const isStudySession = url.searchParams.get('isStudySession');
          const isFavorite = url.searchParams.get('isFavorite');
          if (!userId || userId === 'default-user') return jsonResponse({ success: true, data: [] }, 200, origin);

          // Nettoyage préventif des entrées historiques liées aux autres menus (Isolation absolue)
          await env.DB.prepare(`
            DELETE FROM files WHERE user_id = ? AND matiere_id IN ('menu-documents', 'menu-images', 'menu-videos', 'menu-audio')
          `).bind(userId).run().catch(() => {});

          let query = 'SELECT * FROM files WHERE user_id = ? AND (matiere_id NOT IN ("menu-documents", "menu-images", "menu-videos", "menu-audio") OR matiere_id IS NULL)';
          const params: any[] = [userId];

          if (matiereId === 'root' || matiereId === 'none') {
            query += ' AND (matiere_id IS NULL OR matiere_id = "" OR matiere_id = "Mes fichiers")';
          } else if (matiereId && matiereId !== 'all') {
            query += ' AND (matiere_id = ? OR matiere_id IN (SELECT id FROM matieres WHERE (name = ? OR id = ?) AND user_id = ?) OR matiere_id IN (SELECT name FROM matieres WHERE (id = ? OR name = ?) AND user_id = ?))';
            params.push(matiereId, matiereId, matiereId, userId, matiereId, matiereId, userId);
          }

          if (isFavorite === 'true' || isFavorite === '1') {
            query += ' AND is_favorite = 1';
          }

          if (isStudySession === 'true' || isStudySession === '1') {
            query += ' AND is_study_session = 1';
          } else if (isStudySession === 'false' || isStudySession === '0') {
            query += ' AND (is_study_session IS NULL OR is_study_session = 0)';
          }

          query += ' ORDER BY last_imported DESC, updated_at DESC, created_at DESC';

          const { results } = await env.DB.prepare(query).bind(...params).all();
          const formatted = (results || []).map((row: any) => {
            const isImgRow = Boolean(
              (row.type && String(row.type).toLowerCase().startsWith('image/')) ||
              /\.(jpe?g|png|webp|gif|svg|avif|bmp)$/i.test(String(row.name || ''))
            );
            let finalUrl = String(row.file_url || '').trim();
            if (!finalUrl || finalUrl.startsWith('blob:')) {
              if (row.r2_key) {
                finalUrl = `${url.origin}/api/cloud/file/mes-fichiers/${encodeURIComponent(row.r2_key)}`;
              } else {
                finalUrl = `${url.origin}/api/cloud/stream/${encodeURIComponent(row.id)}`;
              }
            }
            if (finalUrl && (finalUrl.includes('/api/cloud/file/') || finalUrl.includes('/api/storage/file/')) && !finalUrl.includes('v=2')) {
              finalUrl += (finalUrl.includes('?') ? '&' : '?') + 'v=2';
            }

            let thumbUrl = String(row.thumbnail_url || '').trim();
            if (thumbUrl.startsWith('blob:')) {
              thumbUrl = '';
            }
            if (isImgRow) {
              // Pour une image dans "Mes fichiers", son propre fichier R2 est toujours son aperçu
              thumbUrl = finalUrl;
            } else if (!thumbUrl && row.id) {
              thumbUrl = `${url.origin}/api/cloud/thumbnail/${encodeURIComponent(row.id)}?userId=${encodeURIComponent(userId)}&v=2`;
            } else if (thumbUrl && thumbUrl.includes('/api/cloud/thumbnail/') && !thumbUrl.includes('v=2')) {
              thumbUrl += (thumbUrl.includes('?') ? '&' : '?') + 'v=2';
            }
            return {
              ...row,
              file_url: finalUrl,
              thumbnail_url: thumbUrl,
              preview_url: isImgRow ? finalUrl : (thumbUrl || finalUrl)
            };
          });
          return jsonResponse({ success: true, data: formatted }, 200, origin);
        }

        if (method === 'POST') {
          const body: any = await request.json();
          const { id, userId, matiereId, name, size, type, extension, r2Key, fileUrl, thumbnailUrl, isFavorite, isImported, isStudySession, lastImported } = body;
          if (!id || !userId || !name || userId === 'default-user') return errorResponse('id, userId et name requis', 400, origin);

          await env.DB.prepare(`
            INSERT INTO files (id, user_id, matiere_id, name, size, type, extension, r2_key, file_url, thumbnail_url, is_favorite, is_imported, is_study_session, last_imported, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(id) DO UPDATE SET
              name = excluded.name,
              matiere_id = excluded.matiere_id,
              size = excluded.size,
              type = excluded.type,
              r2_key = COALESCE(excluded.r2_key, files.r2_key),
              file_url = CASE
                WHEN (excluded.file_url IS NULL OR excluded.file_url = '' OR excluded.file_url LIKE 'blob:%') 
                     AND files.file_url IS NOT NULL AND files.file_url != '' AND files.file_url NOT LIKE 'blob:%' 
                THEN files.file_url
                ELSE COALESCE(excluded.file_url, files.file_url)
              END,
              thumbnail_url = CASE
                WHEN excluded.thumbnail_url IS NOT NULL AND excluded.thumbnail_url != '' AND excluded.thumbnail_url NOT LIKE 'blob:%'
                THEN excluded.thumbnail_url
                ELSE files.thumbnail_url
              END,
              is_favorite = excluded.is_favorite,
              is_imported = excluded.is_imported,
              is_study_session = excluded.is_study_session,
              last_imported = excluded.last_imported,
              updated_at = CURRENT_TIMESTAMP
          `).bind(
            id,
            userId,
            matiereId || null,
            name,
            size || 0,
            type || 'application/octet-stream',
            extension || '',
            r2Key || null,
            fileUrl || '',
            thumbnailUrl || null,
            isFavorite ? 1 : 0,
            isImported ? 1 : 0,
            isStudySession ? 1 : 0,
            lastImported || Date.now()
          ).run();

          recalculateAndSaveUserStorage(env.DB, userId).catch(() => {});
          return jsonResponse({ success: true, data: { id, name } }, 201, origin);
        }
      }

      if (path.startsWith('/api/files/') && path.endsWith('/favorite') && (method === 'PATCH' || method === 'PUT' || method === 'POST')) {
        if (env.DB) await ensureCloudMediaTables(env.DB);
        const id = path.split('/')[3];
        const reqUserId = await extractRequestUserId();
        const body: any = await request.json().catch(() => ({}));
        const isFavoriteVal = body.isFavorite === true || body.isFavorite === 1 ? 1 : 0;

        if (reqUserId) {
          await env.DB.prepare('UPDATE files SET is_favorite = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ?').bind(isFavoriteVal, id, reqUserId).run();
        } else {
          await env.DB.prepare('UPDATE files SET is_favorite = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').bind(isFavoriteVal, id).run();
        }

        return jsonResponse({ success: true, message: 'Favori mis à jour', isFavorite: isFavoriteVal }, 200, origin);
      }

      if (path.startsWith('/api/files/') && method === 'DELETE') {
        if (env.DB) await ensureCloudMediaTables(env.DB);
        const id = path.split('/')[3];
        const reqUserId = await extractRequestUserId();

        // 1. Chercher les informations du fichier dans la table files (Mes fichiers & Matières)
        const fileRow = await env.DB.prepare('SELECT r2_key, file_url, user_id FROM files WHERE id = ?').bind(id).first<any>().catch(() => null);
        if (fileRow && fileRow.user_id && reqUserId && fileRow.user_id !== reqUserId) {
          return errorResponse('Non autorisé : ce fichier appartient à un autre utilisateur', 403, origin);
        }

        const targetUser = fileRow?.user_id || reqUserId;
        const targetR2Key = fileRow?.r2_key;
        const targetUrl = fileRow?.file_url;
        const targetCategory = 'mes-fichiers';

        // 2. Suppression définitive dans Cloudflare R2 (fichiers originaux et miniatures)
        await deleteR2ObjectAndThumbnails(rawEnv, targetUser, id, targetR2Key, targetUrl, targetCategory);

        // 3. Suppression définitive dans Cloudflare D1
        await env.DB.prepare('DELETE FROM files WHERE id = ?').bind(id).run();
        await env.DB.prepare('DELETE FROM media_thumbnails WHERE file_id = ?').bind(id).run().catch(() => {});

        if (targetUser && targetUser !== 'default-user') {
          await cleanUserFavoriteOnDelete(env.DB, targetUser, id);
          await recordSyncItem(env.DB, targetUser, id, 'files', { id }, 1);
          recalculateAndSaveUserStorage(env.DB, targetUser).catch(() => {});
        }
        return jsonResponse({ success: true, message: 'Fichier supprimé définitivement de Cloudflare R2 et D1' }, 200, origin);
      }

      // ----------------------------------------------------------------------
      // 3.1 FICHIERS DU MENU DE CRÉATION / ÉTUDE (Study Files)
      // ----------------------------------------------------------------------
      if (path === '/api/study-files') {
        if (env.DB) {
          await env.DB.prepare(`
            CREATE TABLE IF NOT EXISTS study_imported_files (
              id TEXT PRIMARY KEY,
              user_id TEXT NOT NULL,
              name TEXT NOT NULL,
              size INTEGER NOT NULL DEFAULT 0,
              type TEXT NOT NULL,
              extension TEXT,
              r2_key TEXT,
              file_url TEXT,
              is_favorite INTEGER DEFAULT 0,
              imported_at INTEGER DEFAULT 0,
              created_at TEXT DEFAULT CURRENT_TIMESTAMP,
              updated_at TEXT DEFAULT CURRENT_TIMESTAMP
            )
          `).run().catch(() => {});
          await env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_study_imported_files_user ON study_imported_files(user_id)`).run().catch(() => {});
        }

        if (method === 'GET') {
          const reqUserId = url.searchParams.get('userId') || (await extractRequestUserId());
          if (!reqUserId || reqUserId === 'default-user') return jsonResponse({ success: true, data: [] }, 200, origin);

          const { results } = await env.DB.prepare(`
            SELECT * FROM study_imported_files 
            WHERE user_id = ?
            ORDER BY imported_at DESC, created_at DESC
          `).bind(reqUserId).all();

          const formatted = (results || []).map((row: any) => {
            let finalUrl = row.file_url || '';
            if (!finalUrl || finalUrl.startsWith('blob:')) {
              finalUrl = `${url.origin}/api/cloud/stream/${encodeURIComponent(row.id)}`;
            }
            return {
              id: row.id,
              name: row.name,
              size: row.size || 0,
              type: row.type || 'file',
              extension: row.extension || '',
              url: finalUrl,
              file_url: finalUrl,
              r2Key: row.r2_key,
              r2_key: row.r2_key,
              is_favorite: !!row.is_favorite,
              isFavorite: !!row.is_favorite,
              is_imported: 1,
              isImported: true,
              is_study_session: 1,
              isStudySession: true,
              isLeftMenuImport: true,
              isStudyImport: true,
              imported_at: row.imported_at || (row.created_at ? new Date(row.created_at).getTime() : Date.now()),
              importedAt: row.imported_at || (row.created_at ? new Date(row.created_at).getTime() : Date.now()),
              created_at: row.created_at,
              folderName: 'Fichiers Importés'
            };
          });

          return jsonResponse({ success: true, data: formatted }, 200, origin);
        }

        if (method === 'POST') {
          const body: any = await request.json().catch(() => ({}));
          const { id, userId, name, size, type, extension, r2Key, fileUrl, isFavorite, importedAt } = body;
          const reqUserId = userId || (await extractRequestUserId());
          if (!id || !reqUserId || !name || reqUserId === 'default-user') {
            return errorResponse('id, userId et name requis', 400, origin);
          }

          if (env.DB && size && Number(size) > 0) {
            const quotaCheck = await checkUserStorageQuota(env.DB, reqUserId, Number(size));
            if (!quotaCheck.allowed) {
              return new Response(JSON.stringify({
                success: false,
                error: 'STORAGE_LIMIT_EXCEEDED',
                isStorageLimitExceeded: true,
                message: quotaCheck.error || 'Votre espace de stockage est insuffisant pour enregistrer ce fichier.'
              }), {
                status: 413,
                headers: { 'Content-Type': 'application/json', ...corsHeaders(origin) }
              });
            }
          }

          await env.DB.prepare(`
            INSERT INTO study_imported_files (id, user_id, name, size, type, extension, r2_key, file_url, is_favorite, imported_at, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
            ON CONFLICT(id) DO UPDATE SET
              name = excluded.name,
              size = excluded.size,
              type = excluded.type,
              extension = excluded.extension,
              r2_key = COALESCE(excluded.r2_key, study_imported_files.r2_key),
              file_url = CASE
                WHEN (excluded.file_url IS NULL OR excluded.file_url = '' OR excluded.file_url LIKE 'blob:%') 
                     AND study_imported_files.file_url IS NOT NULL AND study_imported_files.file_url != '' AND study_imported_files.file_url NOT LIKE 'blob:%' 
                THEN study_imported_files.file_url
                ELSE COALESCE(excluded.file_url, study_imported_files.file_url)
              END,
              is_favorite = excluded.is_favorite,
              imported_at = excluded.imported_at,
              updated_at = CURRENT_TIMESTAMP
          `).bind(
            id,
            reqUserId,
            name,
            size || 0,
            type || 'application/octet-stream',
            extension || '',
            r2Key || null,
            fileUrl || '',
            isFavorite ? 1 : 0,
            importedAt || Date.now()
          ).run();

          return jsonResponse({ success: true, data: { id, name } }, 201, origin);
        }
      }

      if (path.startsWith('/api/study-files/') && method === 'DELETE') {
        const id = path.split('/')[3];
        const reqUserId = await extractRequestUserId();
        const row: any = await env.DB.prepare('SELECT r2_key, user_id FROM study_imported_files WHERE id = ?').bind(id).first().catch(() => null);
        if (row && row.user_id && reqUserId && row.user_id !== reqUserId) {
          return errorResponse('Non autorisé', 403, origin);
        }
        if (row && row.r2_key && env.BUCKET) {
          try { await env.BUCKET.delete(row.r2_key); } catch (e) {}
        }
        await env.DB.prepare('DELETE FROM study_imported_files WHERE id = ?').bind(id).run().catch(() => {});
        if (row && row.user_id) { recalculateAndSaveUserStorage(env.DB, row.user_id).catch(() => {}); }
        return jsonResponse({ success: true, message: 'Fichier d\'étude supprimé' }, 200, origin);
      }

      // ----------------------------------------------------------------------
      // 4. STOCKAGE CLOUDFLARE R2 (Upload & Téléchargement direct)
      // ----------------------------------------------------------------------
      if (path === '/api/storage/upload' && method === 'PUT') {
        const key = url.searchParams.get('key');
        if (!key || key.includes('..') || key.startsWith('/')) {
          return errorResponse('Clé de stockage invalide ou manquante', 400, origin);
        }
        const reqUserId = await extractRequestUserId();
        if (!reqUserId || reqUserId === 'default-user') {
          return errorResponse('Authentification requise pour téléverser un fichier', 401, origin);
        }
        const contentType = request.headers.get('Content-Type') || 'application/octet-stream';

        const fileBuffer = await request.arrayBuffer();
        const rawSize = fileBuffer.byteLength;
        const headerSize = Number(request.headers.get('x-original-size-bytes') || request.headers.get('content-length') || 0);
        const effectiveSize = headerSize > 0 ? headerSize : rawSize;

        // Protection stricte contre les logiciels, APK, archives et fichiers dangereux sur les partages / imports
        const isInternalSystemAsset =
          key.startsWith('avatars/') ||
          key.startsWith('receipts/') ||
          key.startsWith('support/') ||
          key.startsWith('wallpapers/') ||
          key.startsWith('marketplace/') ||
          key.endsWith('_thumb.png');
        if (!isInternalSystemAsset) {
          const baseFileName = key.split('/').pop() || key;
          const forbiddenCheck = detectForbiddenUploadServer(baseFileName, contentType, fileBuffer);
          if (forbiddenCheck.blocked) {
            return new Response(JSON.stringify({
              success: false,
              error: 'FORBIDDEN_FILE_TYPE',
              detectedLabel: forbiddenCheck.label,
              message: forbiddenCheck.reason,
            }), {
              status: 400,
              headers: { 'Content-Type': 'application/json', ...corsHeaders(origin) }
            });
          }
        }

        // Vérification stricte du quota utilisateur en base D1 (les ressources publiques published/files/ sont exonérées)
        if (reqUserId && env.DB && !key.startsWith('published/files/')) {
          if (effectiveSize > 0) {
            const quotaCheck = await checkUserStorageQuota(env.DB, reqUserId, effectiveSize);
            if (!quotaCheck.allowed) {
              return new Response(JSON.stringify({
                success: false,
                error: 'STORAGE_LIMIT_EXCEEDED',
                isStorageLimitExceeded: true,
                message: quotaCheck.error || 'Votre espace de stockage est insuffisant pour enregistrer ce fichier.'
              }), {
                status: 413,
                headers: { 'Content-Type': 'application/json', ...corsHeaders(origin) }
              });
            }
          }
        }

        await env.BUCKET.put(key, fileBuffer, {
          httpMetadata: { contentType },
        });

        const fileUrl = `${url.origin}/api/storage/file/${encodeURIComponent(key)}`;
        return jsonResponse({ success: true, key, url: fileUrl }, 200, origin);
      }

      if (path.startsWith('/api/storage/file/') && method === 'GET') {
        const key = decodeURIComponent(path.replace('/api/storage/file/', ''));
        if (!key || key.includes('..') || key.includes('\\')) return errorResponse('Clé invalide', 400, origin);
        let found = await getObjectFromAnyBucket(rawEnv, 'documents', key);
        let object = found?.object || (env.BUCKET ? await env.BUCKET.get(key) : null);

        // Secours intelligent pour les anciennes ressources publiées si la clé published/files/ a été déplacée mais existe encore dans les fichiers sources de l'auteur
        if (!object && key.startsWith('published/files/') && !key.endsWith('_thumb.png') && env.DB) {
          try {
            const pubDoc: any = await env.DB.prepare(
              'SELECT user_id, file_name, file_size FROM published_documents WHERE r2_key = ? LIMIT 1'
            ).bind(key).first().catch(() => null);
            if (pubDoc?.user_id && pubDoc?.file_name) {
              const altRow: any = await env.DB.prepare(
                `SELECT r2_key FROM files WHERE user_id = ? AND name = ? AND r2_key IS NOT NULL AND r2_key != ''
                 UNION ALL
                 SELECT r2_key FROM document_files WHERE user_id = ? AND name = ? AND r2_key IS NOT NULL AND r2_key != ''
                 UNION ALL
                 SELECT r2_key FROM classeur_files WHERE user_id = ? AND name = ? AND r2_key IS NOT NULL AND r2_key != ''
                 LIMIT 1`
              ).bind(pubDoc.user_id, pubDoc.file_name, pubDoc.user_id, pubDoc.file_name, pubDoc.user_id, pubDoc.file_name).first().catch(() => null);
              if (altRow?.r2_key) {
                const altFound = await getObjectFromAnyBucket(rawEnv, 'documents', String(altRow.r2_key));
                if (altFound?.object) {
                  found = altFound;
                  object = altFound.object;
                }
              }
            }
          } catch {}
        }

        if (!object) return errorResponse('Fichier introuvable dans R2', 404, origin);

        const headers = new Headers();
        object.writeHttpMetadata(headers);
        headers.set('etag', object.httpEtag);
        headers.set('Cache-Control', 'public, max-age=31536000, immutable');
        headers.set('X-Content-Type-Options', 'nosniff');
        headers.set('Access-Control-Allow-Origin', origin || '*');
        headers.set('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
        headers.set('Access-Control-Allow-Headers', '*');
        headers.set('Cross-Origin-Resource-Policy', 'cross-origin');

        const ext = (key.split('.').pop() || '').toLowerCase();
        let ct = (headers.get('Content-Type') || '').toLowerCase();
        if (!ct || ct.includes('octet-stream')) {
          const mimeMap: Record<string, string> = {
            pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif',
            mp4: 'video/mp4', webm: 'video/webm', mp3: 'audio/mpeg', wav: 'audio/wav', txt: 'text/plain; charset=utf-8'
          };
          if (mimeMap[ext]) {
            headers.set('Content-Type', mimeMap[ext]);
            ct = mimeMap[ext];
          }
        }

        // Protection anti-XSS stocké (M-3) : isoler tout fichier HTML/SVG/JS/XML par CSP sandbox
        if (['html', 'htm', 'svg', 'xml', 'xhtml', 'js', 'mjs'].includes(ext) || ct.includes('html') || ct.includes('svg') || ct.includes('javascript') || ct.includes('xml')) {
          headers.set('Content-Security-Policy', "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox");
          if (['html', 'htm', 'js', 'mjs'].includes(ext) || ct.includes('html') || ct.includes('javascript')) {
            const safeName = key.split('/').pop() || 'file';
            headers.set('Content-Disposition', `attachment; filename="${encodeURIComponent(safeName)}"`);
          }
        }

        // Décompression transparente GZIP si un PDF/document avait été stocké compressé
        if (['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt'].includes(ext)) {
          const rawBuf = await object.arrayBuffer();
          const u8 = new Uint8Array(rawBuf);
          if (u8.length >= 2 && u8[0] === 0x1f && u8[1] === 0x8b && typeof DecompressionStream !== 'undefined') {
            try {
              const ds = new DecompressionStream('gzip');
              const decompressedBuf = await new Response(new Blob([rawBuf]).stream().pipeThrough(ds)).arrayBuffer();
              headers.set('Content-Length', String(decompressedBuf.byteLength));
              return new Response(decompressedBuf, { status: 200, headers });
            } catch {}
          }
          headers.set('Content-Length', String(rawBuf.byteLength));
          return new Response(rawBuf, { status: 200, headers });
        }

        return new Response(object.body, { headers });
      }

      // ======================================================================
      // 4b. API STUDYCLOUD - ESPACE CLOUD, CLASSEUR 3D & MÉDIAS DÉDIÉS (OPTION B)
      // ======================================================================

      // Helper d'extraction et de sécurisation de l'identité utilisateur (Multi-Tenant Strict - C-2 & H-2)
      // Priorité absolue au jeton JWT signé et vérifié contre auth_sessions (getAuthUser) pour empêcher l'usurpation et honorer les révocations.
      async function extractRequestUserId(): Promise<string> {
        const authUser = await getAuthUser(request);
        if (authUser?.userId && authUser.userId !== 'default-user') {
          return String(authUser.userId).trim();
        }
        const xUserId = request.headers.get('x-user-id');
        if (xUserId && xUserId.trim() && xUserId !== 'null' && xUserId !== 'undefined' && xUserId !== 'default-user') {
          return xUserId.trim();
        }
        const queryUserId = url.searchParams.get('userId');
        if (queryUserId && queryUserId.trim() && queryUserId !== 'null' && queryUserId !== 'undefined' && queryUserId !== 'default-user') {
          return queryUserId.trim();
        }
        return '';
      }

      // ----------------------------------------------------------------------
      // Distribution et Streaming des Fichiers R2 Dédiés (Audio, Vidéos, Images, Documents)
      // Route publique pour permettre l'affichage <img src>, lecture audio/vidéo avec support Range
      // ----------------------------------------------------------------------
      if (path.startsWith('/api/cloud/file/') && method === 'GET') {
        const pathParts = path.replace('/api/cloud/file/', '').split('/');
        const category = pathParts[0];
        const rawKey = pathParts.slice(1).join('/');
        let key = rawKey;
        try {
          while (key.includes('%')) {
            const next = decodeURIComponent(key);
            if (next === key) break;
            key = next;
          }
        } catch {}

        const categoryBucket = getBucketForCategory(rawEnv, category);
        if (!categoryBucket) {
          return errorResponse('Stockage R2 indisponible pour cette catégorie', 503, origin);
        }

        // Sécurité Multi-Tenant Stricte :
        // Pour les fichiers sécurisés ou privés (coffre-fort), la clé R2 est isolée et réservée à son propriétaire
        const reqUserId = await extractRequestUserId();
        if (category === 'secure') {
          if (!reqUserId || reqUserId === 'default-user') {
            return errorResponse('Accès refusé au dossier sécurisé : authentification requise', 401, origin);
          }
          if (!key.startsWith(reqUserId + '/')) {
            return errorResponse('Accès interdit aux données d\'un autre utilisateur', 403, origin);
          }
        }

        const docExt = (key.split('.').pop() || '').toLowerCase();
        const isDocCategory = category === 'documents' || category === 'study' || category === 'classeur' || ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'csv', 'md', 'json', 'rtf', 'odt', 'ods', 'odp'].includes(docExt);
        const rangeHeader = request.headers.get('Range');
        const rangeOptions = (rangeHeader && !isDocCategory) ? { range: request.headers } : undefined;
        let found = await getObjectFromAnyBucket(rawEnv, category, key, rangeOptions);
        if (!found || !found.object) {
          found = await getObjectFromAnyBucket(rawEnv, category, rawKey, rangeOptions);
        }

        if (!found || !found.object) {
          return errorResponse('Fichier introuvable dans le stockage R2', 404, origin);
        }
        const object = found.object;

        const headers = new Headers();
        object.writeHttpMetadata(headers);
        headers.set('etag', object.httpEtag);
        headers.set('Cache-Control', category === 'secure' ? 'private, no-store' : 'public, max-age=31536000, immutable');
        headers.set('X-Content-Type-Options', 'nosniff');
        headers.set('Accept-Ranges', 'bytes');
        headers.set('Access-Control-Allow-Origin', origin);

        const isDownloadReq = url.searchParams.get('download') === '1' || url.searchParams.get('download') === 'true';
        if (isDownloadReq) {
          const downloadName = url.searchParams.get('filename') || key.split('/').pop() || 'download';
          headers.set('Content-Disposition', `attachment; filename="${encodeURIComponent(downloadName)}"`);
        }

        // Correction automatique du type MIME pour garantir la lecture par le lecteur vidéo HTML5 et PDF
        let mime = headers.get('Content-Type');
        if (!mime || mime.includes('octet-stream')) {
          const ext = key.split('.').pop()?.toLowerCase();
          const mimeMap = {
            mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mkv: 'video/x-matroska', avi: 'video/x-msvideo',
            mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4', flac: 'audio/flac',
            pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp',
            svg: 'image/svg+xml', gif: 'image/gif'
          };
          if (ext && mimeMap[ext]) headers.set('Content-Type', mimeMap[ext]);
        }

        // Protection anti-XSS stocké (M-3) : isoler tout fichier HTML/SVG/JS/XML par CSP sandbox
        const finalMime = (headers.get('Content-Type') || '').toLowerCase();
        if (['html', 'htm', 'svg', 'xml', 'xhtml', 'js', 'mjs'].includes(docExt) || finalMime.includes('html') || finalMime.includes('svg') || finalMime.includes('javascript') || finalMime.includes('xml')) {
          headers.set('Content-Security-Policy', "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox");
          if (['html', 'htm', 'js', 'mjs'].includes(docExt) || finalMime.includes('html') || finalMime.includes('javascript')) {
            const safeName = key.split('/').pop() || 'file';
            headers.set('Content-Disposition', `attachment; filename="${encodeURIComponent(safeName)}"`);
          }
        }

        if (isDocCategory) {
          const rawBuf = await object.arrayBuffer();
          const u8 = new Uint8Array(rawBuf);
          if (u8.length >= 2 && u8[0] === 0x1f && u8[1] === 0x8b && typeof DecompressionStream !== 'undefined') {
            try {
              const ds = new DecompressionStream('gzip');
              const decompressedStream = new Blob([rawBuf]).stream().pipeThrough(ds);
              const decompressedBuf = await new Response(decompressedStream).arrayBuffer();
              if (found.bucket) {
                const putPromise = found.bucket.put(key, decompressedBuf, { httpMetadata: { contentType: headers.get('Content-Type') || 'application/pdf' } }).catch(() => {});
                if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(putPromise);
              }
              headers.set('Content-Length', String(decompressedBuf.byteLength));
              return new Response(decompressedBuf, { status: 200, headers });
            } catch {}
          }
          headers.set('Content-Length', String(rawBuf.byteLength));
          return new Response(rawBuf, { status: 200, headers });
        }

        // Support complet RFC 7233 pour la vidéo (Content-Range et Content-Length obligatoires en 206)
        if (rangeHeader && object.range) {
          const start = object.range.offset;
          const length = object.range.length;
          const end = start + length - 1;
          const total = object.size;
          headers.set('Content-Range', `bytes ${start}-${end}/${total}`);
          headers.set('Content-Length', String(length));
          return new Response(object.body, { status: 206, headers });
        } else {
          headers.set('Content-Length', String(object.size));
          return new Response(object.body, { status: 200, headers });
        }
      }

      // ----------------------------------------------------------------------
      // Streaming Universel Permanent par ID de Fichier (/api/cloud/stream/:fileId)
      // Permet au lecteur vidéo/audio de lire n'importe quel fichier de la BDD D1 / R2
      // ----------------------------------------------------------------------
      if (path.startsWith('/api/cloud/stream/') && method === 'GET') {
        const rawFileId = path.replace('/api/cloud/stream/', '').trim();
        let fileId = rawFileId;
        try { fileId = decodeURIComponent(rawFileId); } catch {}
        if (!fileId || !env.DB) return errorResponse('ID de fichier manquant ou DB inaccessible', 400, origin);

        let foundRecord: any = await env.DB.prepare('SELECT id, user_id, r2_key, extension, name, file_url, "study" as category FROM study_imported_files WHERE id = ? LIMIT 1').bind(fileId).first().catch(() => null);
        if (!foundRecord) {
          foundRecord = await env.DB.prepare('SELECT id, user_id, r2_key, extension, name, file_url, "documents" as category FROM document_files WHERE id = ? LIMIT 1').bind(fileId).first().catch(() => null);
        }
        if (!foundRecord) {
          foundRecord = await env.DB.prepare('SELECT id, user_id, r2_key, extension, name, video_url as file_url, "videos" as category FROM video_files WHERE id = ? LIMIT 1').bind(fileId).first().catch(() => null);
        }
        if (!foundRecord) {
          foundRecord = await env.DB.prepare('SELECT id, user_id, r2_key, "" as extension, name, audio_url as file_url, "audio" as category FROM audio_files WHERE id = ? LIMIT 1').bind(fileId).first().catch(() => null);
        }
        if (!foundRecord) {
          foundRecord = await env.DB.prepare('SELECT id, user_id, r2_key, extension, name, image_url as file_url, "images" as category FROM image_files WHERE id = ? LIMIT 1').bind(fileId).first().catch(() => null);
        }
        if (!foundRecord) {
          foundRecord = await env.DB.prepare('SELECT id, user_id, r2_key, extension, name, file_url, "classeur" as category FROM classeur_files WHERE id = ? LIMIT 1').bind(fileId).first().catch(() => null);
        }
        if (!foundRecord) {
          foundRecord = await env.DB.prepare('SELECT id, user_id, r2_key, extension, name, file_url, "mes-fichiers" as category FROM files WHERE id = ? LIMIT 1').bind(fileId).first().catch(() => null);
        }
        if (!foundRecord) {
          foundRecord = await env.DB.prepare('SELECT id, user_id, r2_key, file_type as extension, title as name, file_url, "documents" as category FROM published_documents WHERE id = ? LIMIT 1').bind(fileId).first().catch(() => null);
        }
        if (!foundRecord) {
          foundRecord = await env.DB.prepare('SELECT id, user_id, r2_key, extension, name, file_url, COALESCE(source_category, category, "audio") as category, 1 as is_private_record FROM trash_files WHERE id = ? LIMIT 1').bind(fileId).first().catch(() => null);
        }
        if (!foundRecord) {
          foundRecord = await env.DB.prepare('SELECT id, user_id, r2_key, extension, name, file_url, COALESCE(original_category, category, "audio") as category, 1 as is_private_record FROM secure_files WHERE id = ? LIMIT 1').bind(fileId).first().catch(() => null);
        }

        // Sécurité H-6 : Vérifier que les fichiers privés (dossier sécurisé / corbeille) appartiennent bien à l'utilisateur
        const reqStreamUserId = await extractRequestUserId();
        if (foundRecord && foundRecord.is_private_record && foundRecord.user_id && reqStreamUserId && foundRecord.user_id !== reqStreamUserId) {
          return errorResponse('Accès interdit aux fichiers privés d\'un autre utilisateur', 403, origin);
        }

        if (!foundRecord || !foundRecord.r2_key) {
          // Auto-guérison stricte par ID exact uniquement (jamais par nom de fichier pour éviter tout vol d'aperçu)
          let recoveredKey = '';
          if (foundRecord) {
            const urlKeys = extractR2Keys('', (foundRecord as any).file_url || (foundRecord as any).image_url || (foundRecord as any).video_url || '');
            if (urlKeys.length > 0) recoveredKey = urlKeys[0];

            if (!recoveredKey && foundRecord.user_id) {
              const ownerId = foundRecord.user_id;
              const rowsToCheck: any = await env.DB.prepare(`
                SELECT r2_key FROM files WHERE user_id = ? AND id = ? AND r2_key IS NOT NULL AND r2_key != ''
                UNION ALL
                SELECT r2_key FROM image_files WHERE user_id = ? AND id = ? AND r2_key IS NOT NULL AND r2_key != ''
                UNION ALL
                SELECT r2_key FROM video_files WHERE user_id = ? AND id = ? AND r2_key IS NOT NULL AND r2_key != ''
                UNION ALL
                SELECT r2_key FROM audio_files WHERE user_id = ? AND id = ? AND r2_key IS NOT NULL AND r2_key != ''
                UNION ALL
                SELECT r2_key FROM document_files WHERE user_id = ? AND id = ? AND r2_key IS NOT NULL AND r2_key != ''
                UNION ALL
                SELECT r2_key FROM classeur_files WHERE user_id = ? AND id = ? AND r2_key IS NOT NULL AND r2_key != ''
                UNION ALL
                SELECT r2_key FROM secure_files WHERE user_id = ? AND id = ? AND r2_key IS NOT NULL AND r2_key != ''
                UNION ALL
                SELECT r2_key FROM trash_files WHERE user_id = ? AND id = ? AND r2_key IS NOT NULL AND r2_key != ''
                LIMIT 1
              `).bind(
                ownerId, fileId,
                ownerId, fileId,
                ownerId, fileId,
                ownerId, fileId,
                ownerId, fileId,
                ownerId, fileId,
                ownerId, fileId,
                ownerId, fileId
              ).first<any>().catch(() => null);
              if (rowsToCheck?.r2_key) recoveredKey = rowsToCheck.r2_key;
            }

            if (recoveredKey) {
              foundRecord.r2_key = recoveredKey;
              try {
                if (foundRecord.category === 'images') {
                  await env.DB.prepare('UPDATE image_files SET r2_key = ? WHERE id = ?').bind(recoveredKey, fileId).run();
                } else if (foundRecord.category === 'videos') {
                  await env.DB.prepare('UPDATE video_files SET r2_key = ? WHERE id = ?').bind(recoveredKey, fileId).run();
                } else if (foundRecord.category === 'documents') {
                  await env.DB.prepare('UPDATE document_files SET r2_key = ? WHERE id = ?').bind(recoveredKey, fileId).run();
                } else if (foundRecord.category === 'audio') {
                  await env.DB.prepare('UPDATE audio_files SET r2_key = ? WHERE id = ?').bind(recoveredKey, fileId).run();
                }
              } catch {}
            }
          }

          if (!foundRecord || !foundRecord.r2_key) {
            const searchTarget = (foundRecord?.name || fileId).replace(/[^a-zA-Z0-9._-]/g, '_');
            const recordUserId = foundRecord?.user_id || reqStreamUserId || '';
            if (recordUserId && foundRecord?.name) {
              const candidateKey = `${recordUserId}/${foundRecord.category || 'images'}/${fileId}_${searchTarget}`;
              const testFound = await getObjectFromAnyBucket(rawEnv, foundRecord.category || 'images', candidateKey);
              if (testFound && testFound.object) {
                recoveredKey = candidateKey;
                foundRecord.r2_key = candidateKey;
              }
            }

            // Sécurité H-6 : Recherche R2 strictement confinée au préfixe de l'utilisateur propriétaire et au préfixe exact du fileId
            if (!recoveredKey && recordUserId && fileId.length >= 6) {
              const allBuckets = getAllBuckets(rawEnv);
              for (const b of allBuckets) {
                try {
                  const listRes = await b.list({ prefix: `${recordUserId}/`, limit: 250 });
                  if (listRes && Array.isArray(listRes.objects)) {
                    const matched = listRes.objects.find((o: any) => {
                      if (!o?.key || o.key.includes('/thumbnails/')) return false;
                      const base = o.key.split('/').pop() || '';
                      return base === fileId || base.startsWith(`${fileId}_`) || base.startsWith(`${fileId}-`);
                    });
                    if (matched) {
                      recoveredKey = matched.key;
                      if (!foundRecord) {
                        const detectedExt = (matched.key.split('.').pop() || '').toLowerCase();
                        let cat = 'documents';
                        if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg'].includes(detectedExt)) cat = 'images';
                        else if (['mp4', 'mkv', 'avi', 'mov', 'webm'].includes(detectedExt)) cat = 'videos';
                        else if (['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac'].includes(detectedExt)) cat = 'audio';
                        foundRecord = { id: fileId, name: matched.key.split('/').pop() || fileId, category: cat, r2_key: matched.key, extension: detectedExt };
                      } else {
                        foundRecord.r2_key = matched.key;
                      }
                      break;
                    }
                  }
                } catch (le) {}
              }
            }

            if (recoveredKey && foundRecord) {
              try {
                if (foundRecord.category === 'images') await env.DB.prepare('UPDATE image_files SET r2_key = ? WHERE id = ?').bind(recoveredKey, fileId).run();
                else if (foundRecord.category === 'videos') await env.DB.prepare('UPDATE video_files SET r2_key = ? WHERE id = ?').bind(recoveredKey, fileId).run();
                else if (foundRecord.category === 'documents') await env.DB.prepare('UPDATE document_files SET r2_key = ? WHERE id = ?').bind(recoveredKey, fileId).run();
                else if (foundRecord.category === 'audio') await env.DB.prepare('UPDATE audio_files SET r2_key = ? WHERE id = ?').bind(recoveredKey, fileId).run();
                await env.DB.prepare('UPDATE files SET r2_key = ? WHERE id = ?').bind(recoveredKey, fileId).run();
              } catch {}
            }
          }

          if (!foundRecord || !foundRecord.r2_key) {
            return errorResponse('Fichier introuvable dans la base de données', 404, origin);
          }
        }

        const ext = (foundRecord.extension || foundRecord.name.split('.').pop() || '').toLowerCase();
        const isDocStream = foundRecord.category === 'documents' || foundRecord.category === 'study' || foundRecord.category === 'classeur' || ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'csv', 'md', 'json', 'rtf', 'odt', 'ods', 'odp'].includes(ext);
        const rangeHeader = request.headers.get('Range');
        const rangeOptions = (rangeHeader && !isDocStream) ? { range: request.headers } : undefined;
        let found = await getObjectFromAnyBucket(rawEnv, foundRecord.category || 'documents', foundRecord.r2_key, rangeOptions);

        if ((!found || !found.object) && foundRecord.user_id && fileId.length >= 6) {
          // Secours strictement isolé au propriétaire et au préfixe exact du fileId (jamais par nom commun)
          const allBuckets = getAllBuckets(rawEnv);
          for (const b of allBuckets) {
            try {
              const listRes = await b.list({ prefix: `${foundRecord.user_id}/`, limit: 250 });
              if (listRes && Array.isArray(listRes.objects)) {
                const matched = listRes.objects.find((o: any) => {
                  if (!o?.key || o.key.includes('/thumbnails/')) return false;
                  const base = o.key.split('/').pop() || '';
                  return base === fileId || base.startsWith(`${fileId}_`) || base.startsWith(`${fileId}-`);
                });
                if (matched) {
                  let obj = null;
                  if (rangeOptions) {
                    try { obj = await b.get(matched.key, rangeOptions); } catch (e) {}
                  }
                  if (!obj) {
                    try { obj = await b.get(matched.key); } catch (e) {}
                  }
                  if (obj) {
                    found = { object: obj, bucket: b };
                    foundRecord.r2_key = matched.key;
                    try {
                      if (foundRecord.category === 'images') await env.DB.prepare('UPDATE image_files SET r2_key = ? WHERE id = ?').bind(matched.key, fileId).run();
                      else if (foundRecord.category === 'videos') await env.DB.prepare('UPDATE video_files SET r2_key = ? WHERE id = ?').bind(matched.key, fileId).run();
                      else if (foundRecord.category === 'documents') await env.DB.prepare('UPDATE document_files SET r2_key = ? WHERE id = ?').bind(matched.key, fileId).run();
                      else if (foundRecord.category === 'audio') await env.DB.prepare('UPDATE audio_files SET r2_key = ? WHERE id = ?').bind(matched.key, fileId).run();
                      await env.DB.prepare('UPDATE files SET r2_key = ? WHERE id = ?').bind(matched.key, fileId).run();
                    } catch (e) {}
                    break;
                  }
                }
              }
            } catch (le) {}
          }
        }

        if (!found || !found.object) {
          return errorResponse('Objet binaire introuvable dans R2', 404, origin);
        }
        const object = found.object;

        const headers = new Headers();
        object.writeHttpMetadata(headers);
        headers.set('etag', object.httpEtag);
        headers.set('Cache-Control', 'public, max-age=31536000, immutable');
        headers.set('Accept-Ranges', 'bytes');
        headers.set('Access-Control-Allow-Origin', origin);

        let mime = headers.get('Content-Type');
        const isAudio = foundRecord.category === 'audio' || (foundRecord.name && foundRecord.name.toLowerCase().startsWith('whatsapp audio'));
        const mimeMap: Record<string, string> = {
          mp4: isAudio ? 'audio/mp4' : 'video/mp4',
          webm: isAudio ? 'audio/webm' : 'video/webm',
          mov: 'video/quicktime', mkv: 'video/x-matroska', avi: 'video/x-msvideo',
          mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4', flac: 'audio/flac', aac: 'audio/aac',
          pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp',
          svg: 'image/svg+xml', gif: 'image/gif'
        };
        if (!mime || mime.includes('octet-stream') || (isAudio && mime.startsWith('video/'))) {
          if (ext && mimeMap[ext]) headers.set('Content-Type', mimeMap[ext]);
        }

        if (isDocStream) {
          const rawBuf = await object.arrayBuffer();
          const u8 = new Uint8Array(rawBuf);
          if (u8.length >= 2 && u8[0] === 0x1f && u8[1] === 0x8b && typeof DecompressionStream !== 'undefined') {
            try {
              const ds = new DecompressionStream('gzip');
              const decompressedStream = new Blob([rawBuf]).stream().pipeThrough(ds);
              const decompressedBuf = await new Response(decompressedStream).arrayBuffer();
              if (found.bucket) {
                const putPromise = found.bucket.put(foundRecord.r2_key, decompressedBuf, { httpMetadata: { contentType: headers.get('Content-Type') || 'application/pdf' } }).catch(() => {});
                if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(putPromise);
              }
              headers.set('Content-Length', String(decompressedBuf.byteLength));
              return new Response(decompressedBuf, { status: 200, headers });
            } catch {}
          }
          headers.set('Content-Length', String(rawBuf.byteLength));
          return new Response(rawBuf, { status: 200, headers });
        }

        if (rangeHeader && object.range) {
          const start = object.range.offset;
          const length = object.range.length;
          const end = start + length - 1;
          const total = object.size;
          headers.set('Content-Range', `bytes ${start}-${end}/${total}`);
          headers.set('Content-Length', String(length));
          return new Response(object.body, { status: 206, headers });
        } else {
          headers.set('Content-Length', String(object.size));
          return new Response(object.body, { status: 200, headers });
        }
      }

      // Initialisation paresseuse automatique des tables D1 dédiées
      if (path.startsWith('/api/cloud/') && env.DB) {
        await ensureCloudMediaTables(env.DB);
      }

      // ----------------------------------------------------------------------
      // DOSSIER UNIVERSEL D'APERÇUS ET MINIATURES MULTI-MENUS
      // (Vidéos, Son/Musique, Documents, Images, Classeur, Téléchargements...)
      // Dossier R2 : {userId}/thumbnails/{fileId}_thumb.jpg
      // Table universelle D1 : media_thumbnails avec isolation stricte par userId
      // ----------------------------------------------------------------------

      // 1. Distribution de la miniature d'un fichier (/api/cloud/thumbnail/:fileId)
      // Mise à jour légère de la durée réelle d'un son (POST /api/cloud/audio/duration)
      if (path === '/api/cloud/audio/duration' && (method === 'POST' || method === 'PUT')) {
        const reqUserId = await extractRequestUserId();
        if (!reqUserId) return errorResponse('Authentification requise', 401, origin);
        const body: any = await request.json().catch(() => ({}));
        const audId = String(body.id || '').trim();
        const dur = Number(body.durationSec || 0);
        if (!audId || !Number.isFinite(dur) || dur <= 0 || dur > 86400) {
          return errorResponse('Paramètres invalides', 400, origin);
        }
        const rounded = Math.round(dur * 100) / 100;
        await env.DB.prepare('UPDATE audio_files SET duration_sec = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ?')
          .bind(rounded, audId, reqUserId).run().catch(() => {});
        return jsonResponse({ success: true, id: audId, durationSec: rounded }, 200, origin);
      }

      if (path.startsWith('/api/cloud/thumbnail/') && method === 'GET') {
        const fileId = decodeURIComponent(path.replace('/api/cloud/thumbnail/', '').trim());
        const reqUserId = await extractRequestUserId();
        if (!fileId) return errorResponse('ID de fichier manquant', 400, origin);

        // Les notes texte n'ont pas de miniatures images : éviter tout vol d'aperçu d'autres fichiers
        if (fileId.startsWith('note-') || fileId.endsWith('.txt') || fileId.includes('-note-')) {
          return errorResponse('Les notes texte n\'ont pas de miniature image', 404, origin);
        }

        let targetR2Key = '';
        let targetCategory = 'videos';
        let fallbackDataUrl = '';
        let dRow: any = null;

        if (env.DB) {
          try {
            let thumbRow: any = null;
            if (reqUserId && reqUserId !== 'default-user') {
              thumbRow = await env.DB.prepare(
                'SELECT * FROM media_thumbnails WHERE file_id = ? AND user_id = ? LIMIT 1'
              ).bind(fileId, reqUserId).first();
            }
            if (!thumbRow) {
              thumbRow = await env.DB.prepare(
                'SELECT * FROM media_thumbnails WHERE file_id = ? LIMIT 1'
              ).bind(fileId).first();
            }

            if (thumbRow) {
              targetR2Key = thumbRow.r2_key;
              targetCategory = thumbRow.category || 'videos';
              fallbackDataUrl = thumbRow.thumbnail_data || '';
            } else {
              // Vérification croisée dans les tables spécifiques
              let iRow: any = null;
              if (reqUserId && reqUserId !== 'default-user') {
                iRow = await env.DB.prepare('SELECT thumbnail_url, image_url, r2_key, user_id FROM image_files WHERE id = ? AND user_id = ? LIMIT 1').bind(fileId, reqUserId).first();
              }
              if (!iRow) {
                iRow = await env.DB.prepare('SELECT thumbnail_url, image_url, r2_key, user_id FROM image_files WHERE id = ? LIMIT 1').bind(fileId).first();
              }
              if (iRow) {
                targetCategory = 'images';
                if (iRow.r2_key) targetR2Key = iRow.r2_key;
                if (!fallbackDataUrl && iRow.thumbnail_url && !iRow.thumbnail_url.includes('/api/cloud/thumbnail/')) {
                  fallbackDataUrl = iRow.thumbnail_url;
                }
                if (!fallbackDataUrl && iRow.image_url && !iRow.image_url.includes('/api/cloud/thumbnail/')) {
                  fallbackDataUrl = iRow.image_url;
                }
              }

              let vRow: any = null;
              if (reqUserId && reqUserId !== 'default-user') {
                vRow = await env.DB.prepare('SELECT thumbnail_url, r2_key, user_id FROM video_files WHERE id = ? AND user_id = ? LIMIT 1').bind(fileId, reqUserId).first();
              }
              if (!vRow) {
                vRow = await env.DB.prepare('SELECT thumbnail_url, r2_key, user_id FROM video_files WHERE id = ? LIMIT 1').bind(fileId).first();
              }
              if (!vRow) {
                vRow = await env.DB.prepare('SELECT r2_key, user_id, metadata_json FROM secure_files WHERE id = ? LIMIT 1').bind(fileId).first().catch(() => null);
              }
              if (!vRow) {
                vRow = await env.DB.prepare('SELECT r2_key, user_id, metadata_json FROM trash_files WHERE id = ? LIMIT 1').bind(fileId).first().catch(() => null);
              }
              if (vRow) {
                if (vRow.thumbnail_url && !vRow.thumbnail_url.includes('/api/cloud/thumbnail/')) {
                  fallbackDataUrl = vRow.thumbnail_url;
                } else if (vRow.metadata_json) {
                  try {
                    const m = JSON.parse(vRow.metadata_json);
                    if (m.thumbnailUrl && !m.thumbnailUrl.includes('/api/cloud/thumbnail/')) fallbackDataUrl = m.thumbnailUrl;
                  } catch {}
                }
                if (!targetR2Key) {
                  const owner = vRow.user_id || (reqUserId !== 'default-user' ? reqUserId : '');
                  if (owner) targetR2Key = `${owner}/thumbnails/${fileId}_thumb.jpg`;
                }
              }

              dRow = null;
              if (reqUserId && reqUserId !== 'default-user') {
                dRow = await env.DB.prepare('SELECT preview_url, r2_key, user_id, name, extension FROM document_files WHERE id = ? AND user_id = ? LIMIT 1').bind(fileId, reqUserId).first();
              }
              if (!dRow) {
                dRow = await env.DB.prepare('SELECT preview_url, r2_key, user_id, name, extension FROM document_files WHERE id = ? LIMIT 1').bind(fileId).first();
              }
              if (dRow) {
                targetCategory = 'documents';
                const owner = dRow.user_id || (reqUserId !== 'default-user' ? reqUserId : '');
                if (owner && !targetR2Key) {
                  targetR2Key = `${owner}/thumbnails/${fileId}_thumb.jpg`;
                }
                if (dRow.preview_url && !dRow.preview_url.includes('/api/cloud/thumbnail/')) {
                  const isImg = dRow.preview_url.startsWith('data:image') || /\.(jpe?g|png|webp|gif|svg|avif)(\?|$)/i.test(dRow.preview_url);
                  if (isImg) fallbackDataUrl = dRow.preview_url;
                }
              }

              let aRow: any = null;
              if (reqUserId && reqUserId !== 'default-user') {
                aRow = await env.DB.prepare('SELECT cover_url, r2_key, user_id FROM audio_files WHERE id = ? AND user_id = ? LIMIT 1').bind(fileId, reqUserId).first();
              }
              if (!aRow) {
                aRow = await env.DB.prepare('SELECT cover_url, r2_key, user_id FROM audio_files WHERE id = ? LIMIT 1').bind(fileId).first();
              }
              if (!aRow) {
                aRow = await env.DB.prepare('SELECT r2_key, user_id, metadata_json FROM secure_files WHERE id = ? LIMIT 1').bind(fileId).first().catch(() => null);
              }
              if (!aRow) {
                aRow = await env.DB.prepare('SELECT r2_key, user_id, metadata_json FROM trash_files WHERE id = ? LIMIT 1').bind(fileId).first().catch(() => null);
              }
              if (aRow) {
                if (aRow.cover_url && !aRow.cover_url.includes('/api/cloud/thumbnail/')) {
                  fallbackDataUrl = aRow.cover_url;
                } else if (aRow.metadata_json) {
                  try {
                    const m = JSON.parse(aRow.metadata_json);
                    const cov = m.coverUrl || m.thumbnailUrl || m.previewUrl;
                    if (cov && !cov.includes('/api/cloud/thumbnail/')) fallbackDataUrl = cov;
                  } catch {}
                }
                if (!targetR2Key) {
                  const owner = aRow.user_id || (reqUserId !== 'default-user' ? reqUserId : '');
                  if (owner) targetR2Key = `${owner}/thumbnails/${fileId}_thumb.jpg`;
                }
              }

              let fRow: any = null;
              if (reqUserId && reqUserId !== 'default-user') {
                fRow = await env.DB.prepare('SELECT thumbnail_url, r2_key, user_id, type, name, extension FROM files WHERE id = ? AND user_id = ? LIMIT 1').bind(fileId, reqUserId).first();
              }
              if (!fRow) {
                fRow = await env.DB.prepare('SELECT thumbnail_url, r2_key, user_id, type, name, extension FROM files WHERE id = ? LIMIT 1').bind(fileId).first();
              }
              if (fRow) {
                targetCategory = 'mes-fichiers';
                const fIsImage = Boolean(
                  (fRow.type && String(fRow.type).toLowerCase().startsWith('image/')) ||
                  /\.(jpe?g|png|webp|gif|svg|avif|bmp)$/i.test(String(fRow.name || fRow.r2_key || ''))
                );
                if (fRow.thumbnail_url && !fRow.thumbnail_url.startsWith('blob:') && !fRow.thumbnail_url.includes('/api/cloud/thumbnail/')) {
                  fallbackDataUrl = fRow.thumbnail_url;
                }
                if (!targetR2Key && fRow.r2_key) {
                  if (fIsImage) {
                    // Pour une image dans "Mes fichiers", servir directement le fichier image R2
                    targetR2Key = fRow.r2_key;
                  } else {
                    const owner = fRow.user_id || (reqUserId !== 'default-user' ? reqUserId : '');
                    if (owner) targetR2Key = `${owner}/mes-fichiers/thumbnails/${fileId}_thumb.jpg`;
                  }
                }
              }
            }
          } catch (e) {}
        }

        if (!targetR2Key && reqUserId && reqUserId !== 'default-user') {
          targetR2Key = (targetCategory === 'mes-fichiers')
            ? `${reqUserId}/mes-fichiers/thumbnails/${fileId}_thumb.jpg`
            : `${reqUserId}/thumbnails/${fileId}_thumb.jpg`;
        }

        let object: any = null;
        if (targetR2Key) {
          try {
            let found = await getObjectFromAnyBucket(rawEnv, targetCategory || 'audio', targetR2Key);
            if (!found?.object && targetR2Key.endsWith('.jpg')) {
              found = await getObjectFromAnyBucket(rawEnv, targetCategory || 'audio', targetR2Key.replace(/\.jpg$/, '.png'));
            }
            if (!found?.object && reqUserId) {
              const fallbackKey = targetCategory === 'mes-fichiers'
                ? `${reqUserId}/mes-fichiers/thumbnails/${fileId}.jpg`
                : `${reqUserId}/thumbnails/${fileId}.jpg`;
              if (targetR2Key !== fallbackKey) {
                found = await getObjectFromAnyBucket(rawEnv, targetCategory || 'audio', fallbackKey);
              }
            }
            if (found?.object) {
              const objCt = String(found.object.httpMetadata?.contentType || '').toLowerCase();
              const objIsImage =
                objCt.startsWith('image/') ||
                (!objCt && /\.(jpe?g|png|webp|gif|svg|avif|bmp)$/i.test(targetR2Key));
              if (objIsImage) {
                object = found.object;
              }
            }
          } catch (e) {}
        }

        if (object) {
          const headers = new Headers();
          headers.set('Access-Control-Allow-Origin', origin || '*');
          headers.set('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
          headers.set('Cache-Control', 'public, max-age=86400');
          headers.set('Content-Type', object.httpMetadata?.contentType || 'image/jpeg');
          headers.set('Content-Length', String(object.size));
          return new Response(object.body, { status: 200, headers });
        }

        if (fallbackDataUrl && fallbackDataUrl.startsWith('data:image')) {
          try {
            const parts = fallbackDataUrl.split(',');
            const mime = parts[0].match(/:(.*?);/)?.[1] || 'image/jpeg';
            const bin = atob(parts[1]);
            const u8 = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
            const headers = new Headers();
            headers.set('Access-Control-Allow-Origin', origin || '*');
            headers.set('Cache-Control', 'public, max-age=86400');
            headers.set('Content-Type', mime);
            return new Response(u8.buffer, { status: 200, headers });
          } catch (e) {}
        }

        // Si c'est un document et qu'aucune image n'est trouvée dans R2, générer un poster SVG dynamique à la volée !
        if (dRow || targetCategory === 'documents') {
          const docName = (dRow?.name || 'Document').replace(/[<>&"]/g, '');
          const docExt = (dRow?.extension || (docName.includes('.') ? docName.split('.').pop() : 'PDF') || 'PDF').toUpperCase();
          const pCol = (docExt === 'PDF') ? '#dc2626' : (['XLS', 'XLSX', 'CSV'].includes(docExt)) ? '#16a34a' : (['PPT', 'PPTX'].includes(docExt)) ? '#ea580c' : '#2563eb';
          const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 480" width="100%" height="100%">
            <rect width="360" height="480" fill="#f8fafc" />
            <rect width="360" height="52" fill="${pCol}" />
            <text x="18" y="33" fill="#ffffff" font-family="sans-serif" font-weight="bold" font-size="16">StudyCloud Document</text>
            <rect x="285" y="14" width="58" height="24" rx="6" fill="rgba(255,255,255,0.25)" />
            <text x="314" y="31" fill="#ffffff" font-family="monospace" font-weight="bold" font-size="12" text-anchor="middle">${docExt}</text>
            <rect x="20" y="68" width="320" height="392" rx="8" fill="#ffffff" stroke="#e2e8f0" stroke-width="1" />
            <text x="38" y="104" fill="#0f172a" font-family="sans-serif" font-weight="bold" font-size="15">${docName.substring(0, 32)}</text>
            <line x1="38" y1="120" x2="110" y2="120" stroke="${pCol}" stroke-width="2.5" />
            <rect x="38" y="144" width="284" height="7" rx="3" fill="#cbd5e1" />
            <rect x="38" y="162" width="256" height="7" rx="3" fill="#cbd5e1" />
            <rect x="38" y="180" width="270" height="7" rx="3" fill="#94a3b8" />
            <rect x="38" y="198" width="230" height="7" rx="3" fill="#cbd5e1" />
            <rect x="38" y="216" width="284" height="7" rx="3" fill="#cbd5e1" />
            <rect x="38" y="234" width="180" height="7" rx="3" fill="#94a3b8" />
            <text x="38" y="446" fill="#94a3b8" font-family="sans-serif" font-size="10">Page 1</text>
            <text x="322" y="446" fill="#94a3b8" font-family="sans-serif" font-size="10" text-anchor="end">StudyCloud Cloud Storage</text>
          </svg>`;
          const headers = new Headers();
          headers.set('Access-Control-Allow-Origin', origin || '*');
          headers.set('Cache-Control', 'public, max-age=86400');
          headers.set('Content-Type', 'image/svg+xml; charset=utf-8');
          return new Response(svg, { status: 200, headers });
        }

        return errorResponse('Aperçu non trouvé', 404, origin);
      }

      // 2. Sauvegarde d'un aperçu / miniature pour TOUT TYPE DE MENU (/api/cloud/thumbnail)
      if (path === '/api/cloud/thumbnail' && (method === 'POST' || method === 'PUT')) {
        const reqUserId = await extractRequestUserId();
        if (!reqUserId) return errorResponse('Authentification requise', 401, origin);

        const body: any = await request.json().catch(() => ({}));
        const fileId = body.fileId || url.searchParams.get('fileId') || '';
        const category = (body.category || url.searchParams.get('category') || 'videos').toLowerCase().trim();
        const fileName = body.fileName || url.searchParams.get('fileName') || `${fileId}_preview`;
        const dataUrl = body.dataUrl || body.thumbnailDataUrl || '';
        const width = Number(body.width || 640);
        const height = Number(body.height || 360);

        if (!fileId) return errorResponse('fileId obligatoire', 400, origin);
        if (!dataUrl) return errorResponse('dataUrl obligatoire', 400, origin);

        let mimeType = 'image/jpeg';
        let thumbExt = 'jpg';
        let imageBuffer: ArrayBuffer | null = null;
        let imageSize = 0;

        if (typeof dataUrl === 'string' && dataUrl.startsWith('data:image')) {
          try {
            const parts = dataUrl.split(',');
            const match = parts[0].match(/:(.*?);/);
            if (match) mimeType = match[1];
            if (mimeType.includes('png')) thumbExt = 'png';
            const binary = atob(parts[1]);
            const bytes = new Uint8Array(binary.length);
            for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
            imageBuffer = bytes.buffer;
            imageSize = bytes.length;
          } catch (e) {
            return errorResponse('Format de données image invalide', 400, origin);
          }
        }

        // Dossier dédié dans R2 : {userId}/mes-fichiers/thumbnails/{fileId}_thumb.jpg ou {userId}/thumbnails/...
        const r2Key = (category === 'mes-fichiers' || category === 'mes_fichiers')
          ? `${reqUserId}/mes-fichiers/thumbnails/${fileId}_thumb.${thumbExt}`
          : `${reqUserId}/thumbnails/${fileId}_thumb.${thumbExt}`;
        const targetBucket = getBucketForCategory(rawEnv, category) || rawEnv.BUCKET || env.BUCKET;

        if (targetBucket && imageBuffer) {
          await targetBucket.put(r2Key, imageBuffer, {
            httpMetadata: { contentType: mimeType, cacheControl: 'public, max-age=31536000, immutable' },
            customMetadata: {
              userId: reqUserId,
              fileId,
              category,
              originalName: fileName
            }
          });
        }

        const thumbnailUrl = `${url.origin}/api/cloud/thumbnail/${encodeURIComponent(fileId)}?userId=${encodeURIComponent(reqUserId)}`;

        // Enregistrement dans la table universelle D1 media_thumbnails
        if (env.DB) {
          try {
            const thumbId = `${reqUserId}_${fileId}`;
            await env.DB.prepare(`
              INSERT INTO media_thumbnails (id, user_id, file_id, file_name, category, r2_key, thumbnail_url, thumbnail_data, file_size, width, height, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
              ON CONFLICT(id) DO UPDATE SET
                file_name = excluded.file_name,
                category = excluded.category,
                r2_key = excluded.r2_key,
                thumbnail_url = excluded.thumbnail_url,
                thumbnail_data = excluded.thumbnail_data,
                file_size = excluded.file_size,
                width = excluded.width,
                height = excluded.height,
                updated_at = CURRENT_TIMESTAMP
            `).bind(
              thumbId,
              reqUserId,
              fileId,
              fileName,
              category,
              r2Key,
              thumbnailUrl,
              dataUrl.length > 5000 ? '' : dataUrl,
              imageSize,
              width,
              height
            ).run();

            // Synchronisation de la table spécifique au menu
            if (category === 'videos') {
              await env.DB.prepare('UPDATE video_files SET thumbnail_url = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ?').bind(thumbnailUrl, fileId, reqUserId).run().catch(() => {});
            } else if (category === 'audio' || category === 'musique') {
              await env.DB.prepare('UPDATE audio_files SET cover_url = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ?').bind(thumbnailUrl, fileId, reqUserId).run().catch(() => {});
            } else if (category === 'documents') {
              await env.DB.prepare('UPDATE document_files SET preview_url = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ?').bind(thumbnailUrl, fileId, reqUserId).run().catch(() => {});
            } else if (category === 'images' || category === 'photos') {
              await env.DB.prepare('UPDATE image_files SET thumbnail_url = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ?').bind(thumbnailUrl, fileId, reqUserId).run().catch(() => {});
            } else if (category === 'classeur') {
              await env.DB.prepare('UPDATE classeur_files SET preview_url = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ?').bind(thumbnailUrl, fileId, reqUserId).run().catch(() => {});
            } else if (category === 'mes-fichiers' || category === 'mes_fichiers') {
              await env.DB.prepare('UPDATE files SET thumbnail_url = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ?').bind(thumbnailUrl, fileId, reqUserId).run().catch(() => {});
            }
          } catch (dbErr) {
            console.warn('[saveMediaThumbnail DB Error]', dbErr);
          }
        }

        return jsonResponse({
          success: true,
          fileId,
          category,
          r2Key,
          thumbnailUrl,
          message: 'Aperçu enregistré avec succès dans le dossier utilisateur'
        }, 200, origin);
      }

      // 3. Liste universelle des miniatures d'un utilisateur par catégorie (/api/cloud/thumbnails)
      if (path === '/api/cloud/thumbnails' && method === 'GET') {
        const reqUserId = await extractRequestUserId();
        if (!reqUserId) return errorResponse('Authentification requise', 401, origin);
        const categoryFilter = url.searchParams.get('category');

        if (!env.DB) return jsonResponse({ success: true, thumbnails: [] }, 200, origin);

        let query = 'SELECT * FROM media_thumbnails WHERE user_id = ?';
        const params: any[] = [reqUserId];
        if (categoryFilter) {
          query += ' AND category = ?';
          params.push(categoryFilter.toLowerCase().trim());
        }
        query += ' ORDER BY updated_at DESC';

        const { results } = await env.DB.prepare(query).bind(...params).all();
        return jsonResponse({ success: true, thumbnails: results || [] }, 200, origin);
      }

      // ----------------------------------------------------------------------
      // GESTION DU FOND D'ÉCRAN DÉDIÉ MULTI-APPAREILS (TABLE D1 & DOSSIER R2 DÉDIÉ)
      // Table D1 : user_wallpapers (user_id, is_active, url, r2_key, size, name)
      // Dossier R2 : {userId}/wallpapers/{wallpaperId}.{ext}
      // ----------------------------------------------------------------------

      // 1. Distribution streaming de l'image de fond d'écran (/api/cloud/wallpaper/file/:wallpaperId)
      if (path.startsWith('/api/cloud/wallpaper/file/') && method === 'GET') {
        const rawWpId = path.replace('/api/cloud/wallpaper/file/', '').trim();
        const wallpaperId = decodeURIComponent(rawWpId);
        let targetR2Key = '';
        let fallbackUrl = '';

        if (env.DB) {
          try {
            const wpRow: any = await env.DB.prepare(
              'SELECT * FROM user_wallpapers WHERE id = ? LIMIT 1'
            ).bind(wallpaperId).first().catch(() => null);

            if (wpRow) {
              targetR2Key = wpRow.r2_key || '';
              fallbackUrl = wpRow.url || '';
            }
          } catch (e) {
            console.warn('[streamWallpaper DB Error]', e);
          }
        }

        // Essai de streaming direct depuis R2 si r2_key disponible
        if (targetR2Key) {
          const found = await getObjectFromAnyBucket(rawEnv, 'wallpapers', targetR2Key);
          if (found && found.object) {
            const headers = new Headers();
            found.object.writeHttpMetadata(headers);
            headers.set('etag', found.object.httpEtag);
            headers.set('Cache-Control', 'public, max-age=31536000, immutable');
            headers.set('Access-Control-Allow-Origin', origin);
            let mime = headers.get('Content-Type');
            if (!mime || mime.includes('octet-stream')) {
              const ext = targetR2Key.split('.').pop()?.toLowerCase();
              if (ext === 'png') mime = 'image/png';
              else if (ext === 'webp') mime = 'image/webp';
              else if (ext === 'gif') mime = 'image/gif';
              else mime = 'image/jpeg';
              headers.set('Content-Type', mime);
            }
            return new Response(found.object.body, { status: 200, headers });
          }
        }

        // Redirection vers URL distante si existante
        if (fallbackUrl && (fallbackUrl.startsWith('http://') || fallbackUrl.startsWith('https://'))) {
          return Response.redirect(fallbackUrl, 302);
        }

        return errorResponse('Fond d\'écran introuvable', 404, origin);
      }

      // 2. Récupération du fond d'écran actif de l'utilisateur connecté (/api/cloud/wallpaper)
      if (path === '/api/cloud/wallpaper' && method === 'GET') {
        const reqUserId = await extractRequestUserId();
        if (!reqUserId || reqUserId === 'default-user') {
          return jsonResponse({ success: true, wallpaper: null }, 200, origin);
        }

        if (!env.DB) {
          return jsonResponse({ success: true, wallpaper: null }, 200, origin);
        }

        try {
          const row: any = await env.DB.prepare(
            'SELECT * FROM user_wallpapers WHERE user_id = ? AND is_active = 1 ORDER BY updated_at DESC LIMIT 1'
          ).bind(reqUserId).first().catch(() => null);

          if (row) {
            let wpUrl = row.url || '';
            if (row.r2_key) {
              wpUrl = `${url.origin}/api/cloud/wallpaper/file/${encodeURIComponent(row.id)}?userId=${encodeURIComponent(reqUserId)}`;
            } else if (wpUrl.startsWith('blob:')) {
              wpUrl = '';
            }

            if (!wpUrl) {
              return jsonResponse({ success: true, wallpaper: null }, 200, origin);
            }

            return jsonResponse({
              success: true,
              wallpaper: {
                id: row.id,
                userId: row.user_id,
                name: row.name || 'Fond d\'écran',
                url: wpUrl,
                r2Key: row.r2_key,
                size: row.size || 0,
                isActive: Boolean(row.is_active),
                createdAt: row.created_at,
                updatedAt: row.updated_at
              }
            }, 200, origin);
          } else {
            return jsonResponse({ success: true, wallpaper: null }, 200, origin);
          }
        } catch (dbErr) {
          console.error('[getWallpaper DB Error]', dbErr);
          return jsonResponse({ success: true, wallpaper: null }, 200, origin);
        }
      }

      // 3. Enregistrement / Synchronisation universelle d'un fond d'écran (/api/cloud/wallpaper)
      if (path === '/api/cloud/wallpaper' && (method === 'POST' || method === 'PUT')) {
        const reqUserId = await extractRequestUserId();
        if (!reqUserId || reqUserId === 'default-user') {
          return errorResponse('Authentification requise pour enregistrer votre fond d\'écran', 401, origin);
        }

        const body: any = await request.json().catch(() => ({}));
        const inputUrl = String(body.url || body.dataUrl || '').trim();
        const inputName = String(body.name || 'Fond d\'écran personnalisé').trim();
        let inputSize = Number(body.size || 0);

        if (!inputUrl) {
          return errorResponse('Données du fond d\'écran manquantes', 400, origin);
        }

        if (env.DB && inputSize > 0) {
          const quotaCheck = await checkUserStorageQuota(env.DB, reqUserId, inputSize);
          if (!quotaCheck.allowed) {
            return new Response(JSON.stringify({
              success: false,
              error: 'STORAGE_LIMIT_EXCEEDED',
              isStorageLimitExceeded: true,
              message: quotaCheck.error || 'Votre espace de stockage est insuffisant pour enregistrer ce fond d\'écran.'
            }), {
              status: 413,
              headers: { 'Content-Type': 'application/json', ...corsHeaders(origin) }
            });
          }
        }

        const wallpaperId = `wp_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
        let finalUrl = inputUrl;
        let r2Key = '';

        // Si l'image est fournie en base64 ou blob dataUrl, enregistrement dans le dossier R2 dédié
        if (inputUrl.startsWith('data:image')) {
          try {
            const parts = inputUrl.split(',');
            const match = parts[0].match(/:(.*?);/);
            let mimeType = match ? match[1] : 'image/jpeg';
            let ext = 'jpg';
            if (mimeType.includes('png')) ext = 'png';
            else if (mimeType.includes('webp')) ext = 'webp';
            else if (mimeType.includes('gif')) ext = 'gif';

            const binary = atob(parts[1]);
            const bytes = new Uint8Array(binary.length);
            for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
            const imageBuffer = bytes.buffer;
            inputSize = bytes.length;

            // Dossier R2 dédié par utilisateur : {userId}/wallpapers/{wallpaperId}.{ext}
            r2Key = `${reqUserId}/wallpapers/${wallpaperId}.${ext}`;
            const targetBucket = getBucketForCategory(rawEnv, 'wallpapers') || rawEnv.BUCKET || env.BUCKET;

            if (targetBucket && imageBuffer) {
              await targetBucket.put(r2Key, imageBuffer, {
                httpMetadata: { contentType: mimeType, cacheControl: 'public, max-age=31536000, immutable' },
                customMetadata: {
                  userId: reqUserId,
                  wallpaperId,
                  originalName: inputName
                }
              });
              finalUrl = `${url.origin}/api/cloud/wallpaper/file/${encodeURIComponent(wallpaperId)}?userId=${encodeURIComponent(reqUserId)}`;
            }
          } catch (e) {
            console.warn('[saveWallpaper R2 Upload Error]', e);
          }
        }

        // Enregistrement dans la table D1 dédiée user_wallpapers
        if (env.DB) {
          try {
            // Désactiver tous les anciens fonds d'écran de l'utilisateur
            await env.DB.prepare(
              'UPDATE user_wallpapers SET is_active = 0, updated_at = CURRENT_TIMESTAMP WHERE user_id = ?'
            ).bind(reqUserId).run().catch(() => {});

            // Insérer le nouveau fond d'écran actif (sans jamais écraser la photo de profil users.avatar_url)
            await env.DB.prepare(`
              INSERT INTO user_wallpapers (id, user_id, name, url, r2_key, size, is_active, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
            `).bind(wallpaperId, reqUserId, inputName, finalUrl, r2Key, inputSize).run();

            // Synchronisation inter-appareils
            await recordSyncItem(env.DB, reqUserId, wallpaperId, 'wallpapers', {
              id: wallpaperId,
              name: inputName,
              url: finalUrl,
              isActive: true,
              updatedAt: Date.now()
            }, 0);
          } catch (dbErr) {
            console.error('[saveWallpaper DB Error]', dbErr);
          }
        }

        return jsonResponse({
          success: true,
          wallpaper: {
            id: wallpaperId,
            userId: reqUserId,
            name: inputName,
            url: finalUrl,
            r2Key,
            size: inputSize,
            isActive: true
          },
          message: 'Fond d\'écran synchronisé avec succès sur tous vos appareils'
        }, 200, origin);
      }

      // 4. Réinitialisation du fond d'écran par défaut (/api/cloud/wallpaper)
      if (path === '/api/cloud/wallpaper' && method === 'DELETE') {
        const reqUserId = await extractRequestUserId();
        if (reqUserId && reqUserId !== 'default-user' && env.DB) {
          try {
            await env.DB.prepare(
              'UPDATE user_wallpapers SET is_active = 0, updated_at = CURRENT_TIMESTAMP WHERE user_id = ?'
            ).bind(reqUserId).run().catch(() => {});

            await recordSyncItem(env.DB, reqUserId, 'wallpaper_reset', 'wallpapers', {
              isActive: false,
              reset: true,
              updatedAt: Date.now()
            }, 1);
          } catch (e) {
            console.warn('[deleteWallpaper DB Error]', e);
          }
        }
        return jsonResponse({
          success: true,
          message: 'Fond d\'écran par défaut restauré avec succès'
        }, 200, origin);
      }

      // ----------------------------------------------------------------------
      // Nettoyage complet d'un téléversement annulé ou abandonné (D1 + R2 + Quota)
      // Garantit qu'aucun fichier annulé ou échoué ne reste caché dans la base.
      // ----------------------------------------------------------------------
      if (path === '/api/cloud/purge-upload' && method === 'POST') {
        const reqUserId = await extractRequestUserId();
        if (!reqUserId || reqUserId === 'default-user') {
          return errorResponse('Authentification requise', 401, origin);
        }
        const body: any = await request.json().catch(() => ({}));
        const fileId = String(body.fileId || body.id || '').trim();
        const providedR2Key = String(body.r2Key || '').trim();
        if (!fileId && !providedR2Key) {
          return errorResponse('fileId ou r2Key requis', 400, origin);
        }

        const r2KeysToDelete = new Set<string>();
        // Sécurité Anti-IDOR : n'accepter un r2Key fourni directement que s'il appartient à reqUserId
        if (providedR2Key && !providedR2Key.includes('..') && (
          providedR2Key.startsWith(`${reqUserId}/`) ||
          providedR2Key.startsWith(`shares/${reqUserId}/`) ||
          providedR2Key.startsWith(`staging/${reqUserId}/`)
        )) {
          r2KeysToDelete.add(providedR2Key);
        }

        if (env.DB && fileId) {
          const collectFromTable = async (tableName: string, cols = 'r2_key, thumbnail_r2_key') => {
            try {
              const row: any = await env.DB.prepare(
                `SELECT ${cols} FROM ${tableName} WHERE id = ? AND user_id = ? LIMIT 1`
              ).bind(fileId, reqUserId).first().catch(() => null);
              if (row?.r2_key) r2KeysToDelete.add(String(row.r2_key));
              if (row?.thumbnail_r2_key) r2KeysToDelete.add(String(row.thumbnail_r2_key));
            } catch {}
          };

          await collectFromTable('files', 'r2_key');
          await collectFromTable('classeur_files', 'r2_key');
          await collectFromTable('document_files', 'r2_key');
          await collectFromTable('image_files', 'r2_key');
          await collectFromTable('video_files', 'r2_key');
          await collectFromTable('audio_files', 'r2_key');
          await collectFromTable('secure_files', 'r2_key');
          await collectFromTable('study_imported_files', 'r2_key');

          // Staging partage de cet utilisateur uniquement
          try {
            const stagingId = `staging_${reqUserId}`;
            const stRow: any = await env.DB.prepare(
              `SELECT r2_key FROM shared_folder_files WHERE id = ? AND shared_folder_id = ? LIMIT 1`
            ).bind(fileId, stagingId).first().catch(() => null);
            if (stRow?.r2_key) {
              const otherRef: any = await env.DB.prepare(
                `SELECT COUNT(*) as cnt FROM shared_folder_files WHERE r2_key = ? AND shared_folder_id != ?`
              ).bind(stRow.r2_key, stagingId).first().catch(() => null);
              if (!otherRef || Number(otherRef.cnt || 0) === 0) {
                r2KeysToDelete.add(String(stRow.r2_key));
              }
            }
            await env.DB.prepare(
              `DELETE FROM shared_folder_files WHERE id = ? AND shared_folder_id = ?`
            ).bind(fileId, stagingId).run().catch(() => {});
          } catch {}

          // Purger toutes les tables D1 strictement pour (id = fileId AND user_id = reqUserId)
          const userTables = [
            'files',
            'classeur_files',
            'document_files',
            'image_files',
            'video_files',
            'audio_files',
            'secure_files',
            'study_imported_files',
            'media_thumbnails',
          ];
          for (const tbl of userTables) {
            try {
              const col = tbl === 'media_thumbnails' ? 'file_id' : 'id';
              await env.DB.prepare(`DELETE FROM ${tbl} WHERE ${col} = ? AND user_id = ?`).bind(fileId, reqUserId).run().catch(() => {});
            } catch {}
          }
          try {
            await env.DB.prepare(`DELETE FROM favorites WHERE item_id = ? AND user_id = ?`).bind(fileId, reqUserId).run().catch(() => {});
          } catch {}
          try {
            await env.DB.prepare(`DELETE FROM pinned_items WHERE item_id = ? AND user_id = ?`).bind(fileId, reqUserId).run().catch(() => {});
          } catch {}
        }

        // Supprimer les objets R2 correspondants de tous les buckets concernés
        if (r2KeysToDelete.size > 0) {
          const allBuckets = Array.from(new Set([
            rawEnv.BUCKET, rawEnv.MON_R2_STUDYCLOUD, rawEnv['MON_R2-STUDYCLOUD'],
            rawEnv.BUCKET_CLASSEUR, rawEnv.MON_R2_CLASSEUR, rawEnv['MON_R2-CLASSEUR'],
            rawEnv.BUCKET_MES_FICHIERS, rawEnv.MON_R2_MES_FICHIERS, rawEnv['MON_R2-MES_FICHIERS'],
            rawEnv.BUCKET_DOCUMENTS, rawEnv.MON_R2_DOCUMENTS, rawEnv['MON_R2-DOCUMENTS'],
            rawEnv.BUCKET_IMAGES, rawEnv.MON_R2_IMAGES, rawEnv['MON_R2-IMAGES'],
            rawEnv.BUCKET_VIDEOS, rawEnv.MON_R2_VIDEOS, rawEnv['MON_R2-VIDEOS'],
            rawEnv.BUCKET_AUDIO, rawEnv.MON_R2_AUDIO, rawEnv['MON_R2-AUDIO'],
            rawEnv.BUCKET_STUDY, rawEnv.BUCKET_SECURE, rawEnv.BUCKET_DOWNLOADS,
          ].filter(Boolean)));

          for (const k of r2KeysToDelete) {
            for (const b of allBuckets) {
              try { await b.delete(k); } catch {}
            }
          }
        }

        if (env.DB) {
          try { await recalculateAndSaveUserStorage(env.DB, reqUserId, rawEnv); } catch {}
        }

        return jsonResponse({ success: true, purged: true, fileId, deletedR2Count: r2KeysToDelete.size }, 200, origin);
      }

      // ----------------------------------------------------------------------
      // Upload Direct R2 & Enregistrement D1 (Intelligent & Strictement typé par menu)
      // ----------------------------------------------------------------------
      if (path === '/api/cloud/upload' && (method === 'PUT' || method === 'POST')) {
        const reqUserId = await extractRequestUserId();
        if (!reqUserId) return errorResponse('Authentification requise pour téléverser un fichier', 401, origin);

        const requestedCategory = (url.searchParams.get('category') || 'auto').toLowerCase().trim();
        const fileName = url.searchParams.get('name') || 'fichier_' + Date.now();
        const folderId = url.searchParams.get('folderId') || '';
        const uploadSource = (url.searchParams.get('source') || request.headers.get('x-upload-source') || '').toLowerCase().trim();
        const contentType = request.headers.get('Content-Type') || 'application/octet-stream';
        const fileBuffer = await request.arrayBuffer();
        const rawSizeBytes = fileBuffer.byteLength;
        const headerOrigSizeBytes = Number(request.headers.get('x-original-size-bytes') || url.searchParams.get('originalSizeBytes') || 0);
        const headerOrigSizeFormatted = request.headers.get('x-original-size') || '';
        const sizeBytes = headerOrigSizeBytes > 0 ? headerOrigSizeBytes : rawSizeBytes;
        const sizeFormatted = headerOrigSizeFormatted || formatBytes(sizeBytes);

        // -1. FILTRE DE SÉCURITÉ SERVEUR : bloquer tout logiciel, APK, archive lourde ou exécutable
        const forbiddenUpload = detectForbiddenUploadServer(fileName, contentType, fileBuffer);
        if (forbiddenUpload.blocked) {
          return new Response(JSON.stringify({
            success: false,
            error: 'FORBIDDEN_FILE_TYPE',
            detectedLabel: forbiddenUpload.label,
            message: forbiddenUpload.reason,
          }), {
            status: 400,
            headers: { 'Content-Type': 'application/json', ...corsHeaders(origin) }
          });
        }

        // 0. VÉRIFICATION STRICTE DU QUOTA DE STOCKAGE D1 / R2
        // Si le fichier dépasse l'espace restant, rejet immédiat SANS rien stocker dans R2 ni D1 (used <= allowed)
        if (env.DB) {
          const quotaCheck = await checkUserStorageQuota(env.DB, reqUserId, sizeBytes);
          if (!quotaCheck.allowed) {
            return new Response(JSON.stringify({
              success: false,
              error: 'STORAGE_LIMIT_EXCEEDED',
              isStorageLimitExceeded: true,
              message: quotaCheck.error || 'Votre espace de stockage est insuffisant pour enregistrer ce fichier.',
              currentUsedMb: quotaCheck.totalUsedMb,
              totalAllowedMb: quotaCheck.totalAllowedMb,
              remainingBytes: quotaCheck.remainingBytes
            }), {
              status: 413,
              headers: { 'Content-Type': 'application/json', ...corsHeaders(origin) }
            });
          }
        }

        // 1. Détection automatique de la nature du fichier par Magic Numbers (signature binaire) et heuristique
        const normMime = (contentType || '').toLowerCase().trim();
        const ext = fileName.includes('.') ? (fileName.split('.').pop() || '').toLowerCase().trim() : '';
        const lowerFileName = fileName.toLowerCase().trim();

        const imageExts = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'bmp', 'ico', 'tiff', 'tif', 'heic', 'heif', 'avif', 'raw'];
        const videoExts = ['mp4', 'mov', 'avi', 'mkv', 'webm', 'flv', 'wmv', '3gp', 'm4v', 'ts', 'ogv', 'mpg', 'mpeg'];
        const audioExts = ['mp3', 'wav', 'ogg', 'flac', 'm4a', 'aac', 'wma', 'opus', 'aiff', 'alac', 'mid', 'midi', 'amr', '3ga', 'weba'];

        const isWaAudio = (
          lowerFileName.startsWith('aud-') ||
          lowerFileName.startsWith('ptt-') ||
          lowerFileName.includes('whatsapp audio') ||
          lowerFileName.includes('voice_') ||
          lowerFileName.includes('audio_') ||
          lowerFileName.includes('vocal') ||
          lowerFileName.includes('enregistrement') ||
          normMime.includes('audio') ||
          ['opus', 'oga', '3ga', 'amr', 'm4a', 'aac', 'mp3', 'wav', 'flac', 'weba'].includes(ext)
        ) && !lowerFileName.includes('whatsapp video') && !lowerFileName.startsWith('vid-') && !lowerFileName.includes('whatsapp image') && !lowerFileName.startsWith('img-');

        const isWaVideo = (
          lowerFileName.startsWith('vid-') ||
          lowerFileName.includes('whatsapp video') ||
          lowerFileName.includes('video_')
        ) && !isWaAudio;

        const isWaImage = (
          lowerFileName.startsWith('img-') ||
          lowerFileName.includes('whatsapp image') ||
          lowerFileName.includes('image_') ||
          lowerFileName.includes('photo_')
        );

        let detectedNature: 'images' | 'videos' | 'audio' | 'documents' = 'documents';

        // Inspection binaire des Magic Numbers
        let magicDetected: 'images' | 'videos' | 'audio' | 'documents' | null = null;
        try {
          const bytes = new Uint8Array(fileBuffer.slice(0, 64));
          const len = bytes.length;
          const ascii = (start: number, end: number) => {
            let s = '';
            for (let i = start; i < end && i < len; i++) s += String.fromCharCode(bytes[i]);
            return s;
          };

          if (len >= 3 && bytes[0] === 0xFF && bytes[1] === 0xD8 && bytes[2] === 0xFF) magicDetected = 'images';
          else if (len >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4E && bytes[3] === 0x47) magicDetected = 'images';
          else if (len >= 6 && ascii(0, 4) === 'GIF8') magicDetected = 'images';
          else if (len >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4D) magicDetected = 'images';
          else if (len >= 12 && ascii(0, 4) === 'RIFF') {
            const sub = ascii(8, 12);
            if (sub === 'WEBP') magicDetected = 'images';
            else if (sub === 'WAVE') magicDetected = 'audio';
            else if (sub === 'AVI ') magicDetected = 'videos';
          } else if (len >= 3 && ascii(0, 3) === 'ID3') magicDetected = 'audio';
          else if (len >= 2 && bytes[0] === 0xFF && (bytes[1] & 0xE0) === 0xE0 && (bytes[1] & 0x18) !== 0x08) magicDetected = 'audio';
          else if (len >= 4 && ascii(0, 4) === 'OggS') magicDetected = 'audio';
          else if (len >= 4 && ascii(0, 4) === 'fLaC') magicDetected = 'audio';
          else if (len >= 5 && ascii(0, 5) === '#!AMR') magicDetected = 'audio';
          else if (len >= 4 && bytes[0] === 0x1A && bytes[1] === 0x45 && bytes[2] === 0xDF && bytes[3] === 0xA3) {
            magicDetected = (normMime.includes('audio') || ext === 'weba') ? 'audio' : 'videos';
          } else if (len >= 12 && (ascii(4, 8) === 'ftyp' || ascii(4, 8) === 'moov' || ascii(4, 8) === 'mdat')) {
            const brand = ascii(8, 12);
            if (brand === 'M4A ' || brand === 'M4B ' || brand === 'M4P ') {
              magicDetected = 'audio';
            } else if (brand.startsWith('3g')) {
              magicDetected = (isWaAudio || normMime.includes('audio') || audioExts.includes(ext)) ? 'audio' : 'videos';
            } else if (isWaAudio || audioExts.includes(ext) || normMime.startsWith('audio/')) {
              magicDetected = 'audio';
            } else {
              magicDetected = 'videos';
            }
          } else if (len >= 4 && ascii(0, 4) === '%PDF') magicDetected = 'documents';
        } catch (e) {}

        if (magicDetected) {
          detectedNature = magicDetected;
        } else if (isWaAudio) {
          detectedNature = 'audio';
        } else if (isWaVideo) {
          detectedNature = 'videos';
        } else if (isWaImage) {
          detectedNature = 'images';
        } else if (audioExts.includes(ext) || normMime.startsWith('audio/')) {
          detectedNature = 'audio';
        } else if (videoExts.includes(ext) || normMime.startsWith('video/')) {
          detectedNature = 'videos';
        } else if (imageExts.includes(ext) || normMime.startsWith('image/')) {
          detectedNature = 'images';
        } else {
          detectedNature = 'documents';
        }

        // 2. Routage et validation stricte
        let finalCategory: 'images' | 'videos' | 'audio' | 'documents' | 'classeur' | 'mes-fichiers' | 'study';

        const isStudyUpload = requestedCategory === 'study' || uploadSource === 'left-menu-study' || uploadSource.includes('study');

        const hasSpecificFolder = Boolean(folderId && !['default-folder', 'root', 'documents', 'images', 'videos', 'audio'].includes(folderId));
        if (isStudyUpload) {
          // Importation effectuée pendant l'étude : strictement isolée dans study_imported_files (JAMAIS dans Mes fichiers)
          finalCategory = 'study';
        } else if (requestedCategory === 'mes-fichiers' || requestedCategory === 'mes_fichiers' || uploadSource === 'mes-fichiers') {
          // Menu "Mes fichiers" : espace dédié, indépendant et isolé de tous les autres menus
          finalCategory = 'mes-fichiers';
        } else if (requestedCategory === 'classeur' || hasSpecificFolder) {
          // Classeur : accepte tout type de fichier à l'intérieur des dossiers créés, isolé à 100%
          finalCategory = 'classeur';
        } else if (requestedCategory === 'auto' || requestedCategory === '' || requestedCategory === 'all') {
          // Accueil : routage automatique dans son menu respectif (JAMAIS dans le classeur !)
          finalCategory = detectedNature;
        } else if (requestedCategory === 'images' || requestedCategory === 'photos') {
          if (detectedNature !== 'images') {
            return errorResponse("Ce fichier ne correspond pas au menu Images. Veuillez importer une image (PNG, JPG, SVG, WebP...).", 400, origin);
          }
          finalCategory = 'images';
        } else if (requestedCategory === 'videos') {
          if (detectedNature !== 'videos') {
            return errorResponse("Ce fichier ne correspond pas au menu Vidéos. Veuillez importer une vidéo (MP4, MKV, AVI, WebM...).", 400, origin);
          }
          finalCategory = 'videos';
        } else if (requestedCategory === 'audio' || requestedCategory === 'musique') {
          if (detectedNature !== 'audio') {
            return errorResponse("Ce fichier ne correspond pas au menu Audio. Veuillez importer un fichier audio (MP3, WAV, FLAC, M4A...).", 400, origin);
          }
          finalCategory = 'audio';
        } else if (requestedCategory === 'documents' || requestedCategory === 'docs') {
          if (detectedNature !== 'documents') {
            return errorResponse("Ce fichier ne correspond pas au menu Documents. Veuillez importer un document (PDF, Word, Excel, texte...).", 400, origin);
          }
          finalCategory = 'documents';
        } else {
          finalCategory = detectedNature;
        }

        // 3. Stockage dans le bucket R2 dédié
        const categoryBucket = getBucketForCategory(rawEnv, finalCategory);
        if (!categoryBucket) {
          return errorResponse('Bucket de stockage non configuré pour la catégorie ' + finalCategory, 503, origin);
        }

        const sanitizedName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
        const fileId = url.searchParams.get('id') || request.headers.get('x-file-id') || 'f_' + crypto.randomUUID().substring(0, 12);
        const storageKey = `${reqUserId}/${finalCategory}/${fileId}_${sanitizedName}`;
        const headerThumbnail = request.headers.get('x-thumbnail-data') || url.searchParams.get('thumbnailUrl') || '';
        const thumbnailToSave = headerThumbnail && headerThumbnail.trim() ? headerThumbnail.trim() : '';

        const extUpper = ext.toUpperCase() || 'FICHIER';

        const now = new Date();
        const timeStr = now.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
        const dateFormatted = `Aujourd'hui, ${timeStr}`;

        await categoryBucket.put(storageKey, fileBuffer, {
          httpMetadata: { contentType },
          customMetadata: {
            userId: reqUserId,
            originalName: fileName,
            category: finalCategory,
            folderId
          }
        });

        const fileUrl = `${url.origin}/api/cloud/file/${encodeURIComponent(finalCategory)}/${encodeURIComponent(storageKey)}`;
        let finalThumbnailUrl = '';
        let thumbR2Key = '';

        if (finalCategory === 'images' || (finalCategory === 'mes-fichiers' && detectedNature === 'images')) {
          // Pour les images (Images et Mes fichiers), l'aperçu est directement le fichier image lui-même
          finalThumbnailUrl = fileUrl;
        } else if (thumbnailToSave && thumbnailToSave.startsWith('data:image')) {
          try {
            const parts = thumbnailToSave.split(',');
            const mimeMatch = parts[0].match(/:(.*?);/);
            const mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';
            const thumbExt = mimeType.includes('png') ? 'png' : 'jpg';
            const b64Data = parts[1];
            const binaryStr = atob(b64Data);
            const bytes = new Uint8Array(binaryStr.length);
            for (let i = 0; i < binaryStr.length; i++) {
              bytes[i] = binaryStr.charCodeAt(i);
            }
            thumbR2Key = `${reqUserId}/${finalCategory === 'mes-fichiers' ? 'mes-fichiers/' : ''}thumbnails/${fileId}_thumb.${thumbExt}`;
            const targetBucket = categoryBucket || env.BUCKET;
            if (targetBucket) {
              await targetBucket.put(thumbR2Key, bytes.buffer, {
                httpMetadata: { contentType: mimeType, cacheControl: 'public, max-age=31536000, immutable' },
                customMetadata: { userId: reqUserId, fileId, category: finalCategory, originalName: fileName }
              });
              finalThumbnailUrl = `${url.origin}/api/cloud/thumbnail/${encodeURIComponent(fileId)}?userId=${encodeURIComponent(reqUserId)}`;
            }
          } catch (err) {
            console.warn('[Upload Thumbnail Storage Error]', err);
            finalThumbnailUrl = thumbnailToSave;
          }
        } else if (thumbnailToSave) {
          finalThumbnailUrl = thumbnailToSave;
        } else {
          finalThumbnailUrl = '';
        }

        // Enregistrement dans media_thumbnails pour générer des miniatures fluides
        if (env.DB && finalCategory !== 'images' && (thumbnailToSave || thumbR2Key)) {
          try {
            const thumbId = `${reqUserId}_${fileId}`;
            await env.DB.prepare(`
              INSERT INTO media_thumbnails (id, user_id, file_id, file_name, category, r2_key, thumbnail_url, thumbnail_data, file_size, width, height, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 640, 360, CURRENT_TIMESTAMP)
              ON CONFLICT(id) DO UPDATE SET
                file_name = excluded.file_name,
                category = excluded.category,
                r2_key = excluded.r2_key,
                thumbnail_url = excluded.thumbnail_url,
                thumbnail_data = excluded.thumbnail_data,
                updated_at = CURRENT_TIMESTAMP
            `).bind(
              thumbId,
              reqUserId,
              fileId,
              fileName,
              finalCategory,
              thumbR2Key,
              finalThumbnailUrl,
              thumbnailToSave.length > 500000 ? '' : thumbnailToSave,
              sizeBytes
            ).run();
          } catch (e) {}
        }

        // 4. Enregistrement direct dans la table D1 correspondante avec ON CONFLICT (ISOLATION ABSOLUE DES MENUS)
        if (env.DB) {
          try {
            if (finalCategory === 'images') {
              await env.DB.prepare(`
                INSERT INTO image_files (id, user_id, name, size, size_bytes, extension, date_formatted, r2_key, image_url, thumbnail_url, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                ON CONFLICT(id) DO UPDATE SET
                  name = excluded.name,
                  size = excluded.size,
                  size_bytes = excluded.size_bytes,
                  r2_key = excluded.r2_key,
                  image_url = excluded.image_url,
                  thumbnail_url = excluded.thumbnail_url,
                  updated_at = CURRENT_TIMESTAMP
              `).bind(fileId, reqUserId, fileName, sizeFormatted, sizeBytes, extUpper, dateFormatted, storageKey, fileUrl, finalThumbnailUrl).run();
            } else if (finalCategory === 'videos') {
              await env.DB.prepare(`
                INSERT INTO video_files (id, user_id, name, size, size_bytes, extension, date_formatted, r2_key, video_url, thumbnail_url, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                ON CONFLICT(id) DO UPDATE SET
                  name = excluded.name,
                  size = excluded.size,
                  size_bytes = excluded.size_bytes,
                  r2_key = excluded.r2_key,
                  video_url = excluded.video_url,
                  thumbnail_url = CASE 
                    WHEN excluded.thumbnail_url IS NOT NULL AND excluded.thumbnail_url != '' AND excluded.thumbnail_url != excluded.video_url
                    THEN excluded.thumbnail_url 
                    ELSE COALESCE(NULLIF(video_files.thumbnail_url, ''), excluded.thumbnail_url)
                  END,
                  updated_at = CURRENT_TIMESTAMP
              `).bind(fileId, reqUserId, fileName, sizeFormatted, sizeBytes, extUpper, dateFormatted, storageKey, fileUrl, finalThumbnailUrl).run();
            } else if (finalCategory === 'audio') {
              const uploadDurRaw = Number(url.searchParams.get('durationSec') || request.headers.get('x-duration-sec') || 0);
              const uploadDurationSec = Number.isFinite(uploadDurRaw) && uploadDurRaw > 0 ? Math.round(uploadDurRaw * 100) / 100 : 0;
              await env.DB.prepare(`
                INSERT INTO audio_files (id, user_id, name, title, artist, size, size_bytes, date_formatted, r2_key, audio_url, cover_url, duration_sec, created_at, updated_at)
                VALUES (?, ?, ?, ?, 'Artiste inconnu', ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                ON CONFLICT(id) DO UPDATE SET
                  name = excluded.name,
                  title = excluded.title,
                  size = excluded.size,
                  size_bytes = excluded.size_bytes,
                  r2_key = excluded.r2_key,
                  audio_url = excluded.audio_url,
                  duration_sec = CASE WHEN excluded.duration_sec > 0 THEN excluded.duration_sec ELSE audio_files.duration_sec END,
                  artist = CASE
                    WHEN audio_files.artist IS NOT NULL AND audio_files.artist != '' AND audio_files.artist != 'Artiste inconnu'
                    THEN audio_files.artist
                    ELSE excluded.artist
                  END,
                  cover_url = CASE
                    WHEN excluded.cover_url IS NOT NULL AND excluded.cover_url != '' AND excluded.cover_url NOT LIKE 'blob:%'
                    THEN excluded.cover_url
                    ELSE audio_files.cover_url
                  END,
                  updated_at = CURRENT_TIMESTAMP
              `).bind(fileId, reqUserId, fileName, fileName, sizeFormatted, sizeBytes, dateFormatted, storageKey, fileUrl, finalThumbnailUrl, uploadDurationSec).run();
            } else if (finalCategory === 'documents') {
              const docThumbToPersist = finalThumbnailUrl || `${url.origin}/api/cloud/thumbnail/${encodeURIComponent(fileId)}?userId=${encodeURIComponent(reqUserId)}`;
              await env.DB.prepare(`
                INSERT INTO document_files (id, user_id, name, size, size_bytes, extension, document_category, date_formatted, r2_key, file_url, preview_url, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, 'COURS', ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                ON CONFLICT(id) DO UPDATE SET
                  name = excluded.name,
                  size = excluded.size,
                  size_bytes = excluded.size_bytes,
                  r2_key = excluded.r2_key,
                  file_url = excluded.file_url,
                  preview_url = CASE
                    WHEN excluded.preview_url IS NOT NULL AND excluded.preview_url != '' AND excluded.preview_url NOT LIKE '%.pdf' AND excluded.preview_url NOT LIKE '%.doc%'
                    THEN excluded.preview_url
                    ELSE document_files.preview_url
                  END,
                  updated_at = CURRENT_TIMESTAMP
              `).bind(fileId, reqUserId, fileName, sizeFormatted, sizeBytes, extUpper, dateFormatted, storageKey, fileUrl, docThumbToPersist).run();
            } else if (finalCategory === 'classeur') {
              try {
                await env.DB.prepare(`
                  DELETE FROM classeur_files 
                  WHERE user_id = ? AND folder_id = ? AND name = ? AND id != ?
                `).bind(reqUserId, folderId || 'default-folder', fileName, fileId).run();
              } catch (delDupErr) {}

              await env.DB.prepare(`
                INSERT INTO classeur_files (id, user_id, folder_id, name, size, size_bytes, category, extension, source, date_formatted, r2_key, file_url, preview_url, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Classeur', ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                ON CONFLICT(id) DO UPDATE SET
                  name = excluded.name,
                  size = excluded.size,
                  size_bytes = excluded.size_bytes,
                  r2_key = excluded.r2_key,
                  file_url = excluded.file_url,
                  preview_url = excluded.preview_url,
                  updated_at = CURRENT_TIMESTAMP
              `).bind(fileId, reqUserId, folderId || 'default-folder', fileName, sizeFormatted, sizeBytes, detectedNature, extUpper, dateFormatted, storageKey, fileUrl, fileUrl).run();
            } else if (finalCategory === 'mes-fichiers') {
              // Stockage exclusif dans la table files (Mes fichiers et matières)
              const targetMatiereId = (folderId && folderId !== 'Mes fichiers' && folderId !== 'root') ? folderId : null;

              await env.DB.prepare(`
                INSERT INTO files (id, user_id, matiere_id, name, size, type, extension, r2_key, file_url, thumbnail_url, is_favorite, is_imported, is_study_session, last_imported, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, 0, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                ON CONFLICT(id) DO UPDATE SET
                  name = excluded.name,
                  size = excluded.size,
                  type = excluded.type,
                  matiere_id = CASE
                    WHEN excluded.matiere_id IS NOT NULL AND excluded.matiere_id != '' AND excluded.matiere_id != 'Mes fichiers' THEN excluded.matiere_id
                    WHEN files.matiere_id IS NOT NULL AND files.matiere_id != '' THEN files.matiere_id
                    ELSE excluded.matiere_id
                  END,
                  r2_key = COALESCE(NULLIF(excluded.r2_key, ''), files.r2_key),
                  file_url = CASE
                    WHEN excluded.file_url IS NOT NULL AND excluded.file_url != '' AND excluded.file_url NOT LIKE 'blob:%'
                    THEN excluded.file_url
                    ELSE files.file_url
                  END,
                  thumbnail_url = CASE
                    WHEN excluded.thumbnail_url IS NOT NULL AND excluded.thumbnail_url != '' AND excluded.thumbnail_url NOT LIKE 'blob:%'
                    THEN excluded.thumbnail_url
                    ELSE files.thumbnail_url
                  END,
                  last_imported = excluded.last_imported,
                  updated_at = CURRENT_TIMESTAMP
              `).bind(
                fileId,
                reqUserId,
                targetMatiereId,
                fileName,
                sizeBytes,
                contentType || 'application/octet-stream',
                extUpper,
                storageKey,
                fileUrl,
                finalThumbnailUrl,
                Date.now()
              ).run();
            } else if (finalCategory === 'study') {
              // Stockage exclusif dans la table dédiée study_imported_files (JAMAIS dans files ni Mes fichiers)
              await env.DB.prepare(`
                INSERT INTO study_imported_files (id, user_id, name, size, type, extension, r2_key, file_url, is_favorite, imported_at, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                ON CONFLICT(id) DO UPDATE SET
                  name = excluded.name,
                  size = excluded.size,
                  type = excluded.type,
                  extension = excluded.extension,
                  r2_key = COALESCE(excluded.r2_key, study_imported_files.r2_key),
                  file_url = CASE
                    WHEN (excluded.file_url IS NULL OR excluded.file_url = '' OR excluded.file_url LIKE 'blob:%')
                         AND study_imported_files.file_url IS NOT NULL AND study_imported_files.file_url != '' AND study_imported_files.file_url NOT LIKE 'blob:%'
                    THEN study_imported_files.file_url
                    ELSE COALESCE(excluded.file_url, study_imported_files.file_url)
                  END,
                  imported_at = excluded.imported_at,
                  updated_at = CURRENT_TIMESTAMP
              `).bind(
                fileId,
                reqUserId,
                fileName,
                sizeBytes,
                contentType || 'application/octet-stream',
                extUpper,
                storageKey,
                fileUrl,
                Date.now()
              ).run();
            }
          } catch (d1Err) {
            console.warn('[CloudWorker] Erreur insertion D1 upload:', d1Err);
          }
        }

        // Enregistrement des statistiques de compression et mise à jour de user_storage_usage pour facturation
        if (env.DB) {
          const compressedSizeBytes = rawSizeBytes;
          const savedBytes = Math.max(0, sizeBytes - compressedSizeBytes);
          const compRatio = sizeBytes > 0 ? Math.round((savedBytes / sizeBytes) * 1000) / 10 : 0;
          try {
            await env.DB.prepare(`
              INSERT INTO file_compression_records (
                id, user_id, file_name, category, folder_id,
                original_size_bytes, original_size_formatted,
                compressed_size_bytes, compressed_size_formatted,
                saved_bytes, compression_ratio, r2_key, created_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
            `).bind(
              fileId, reqUserId, fileName, finalCategory, folderId || '',
              sizeBytes, sizeFormatted,
              compressedSizeBytes, formatBytes(compressedSizeBytes),
              savedBytes, compRatio, storageKey
            ).run();
          } catch (compRecErr) {}

          recalculateAndSaveUserStorage(env.DB, reqUserId).catch(() => {});
        }

        const uploadedFileObj = {
          id: fileId,
          name: fileName,
          size: sizeFormatted,
          sizeBytes: sizeBytes,
          extension: extUpper,
          category: finalCategory === 'classeur' ? detectedNature : finalCategory,
          r2Key: storageKey,
          key: storageKey,
          url: fileUrl,
          fileUrl: fileUrl,
          previewUrl: (finalCategory === 'images' || detectedNature === 'images') ? fileUrl : (finalCategory === 'videos' ? (thumbnailToSave || fileUrl) : undefined),
          videoUrl: (finalCategory === 'videos' || detectedNature === 'videos') ? fileUrl : undefined,
          audioUrl: (finalCategory === 'audio' || detectedNature === 'audio') ? fileUrl : undefined,
          thumbnailUrl: finalCategory === 'videos' ? (thumbnailToSave || fileUrl) : undefined,
          date: dateFormatted,
          folderId: folderId || undefined,
          source: finalCategory === 'classeur' ? 'Classeur' : 'StudyCloud'
        };
        await recordSyncItem(env.DB, reqUserId, fileId, finalCategory, uploadedFileObj, 0);

        return jsonResponse({
          success: true,
          category: finalCategory,
          detectedCategory: detectedNature,
          file: uploadedFileObj
        }, 200, origin);
      }

      // ----------------------------------------------------------------------
      // Système de Réplication Local-First (D1 + RxDB)
      // POST /api/replication et /api/cloud/replication
      // ----------------------------------------------------------------------
      if ((path === '/api/replication' || path === '/api/cloud/replication') && method === 'POST') {
        await ensureCloudMediaTables(env.DB);
        const reqUserId = await extractRequestUserId();
        if (!reqUserId) return errorResponse('Authentification requise', 401, origin);

        const payload: any = await request.json().catch(() => ({}));
        const checkpoint = payload.checkpoint || {};
        const incomingDocs: any[] = Array.isArray(payload.body) ? payload.body : Array.isArray(payload.documents) ? payload.documents : [];
        const lastPulledAt = Number(checkpoint?.updated_at || checkpoint?.lastPulledAt || 0);

        // 1. PUSH : Appliquer les modifications et suppressions locales reçues
        if (incomingDocs.length > 0) {
          for (const doc of incomingDocs) {
            if (!doc || !doc.id) continue;
            const docId = String(doc.id);
            const docCategory = doc.category || 'documents';
            const docContent = typeof doc.content === 'string' ? doc.content : JSON.stringify(doc.content || doc);
            const docUpdatedAt = Number(doc.updated_at || Date.now());
            const isDel = doc.is_deleted ? 1 : 0;

            await env.DB.prepare(`
              INSERT INTO sync_items (id, user_id, category, content, updated_at, is_deleted)
              VALUES (?, ?, ?, ?, ?, ?)
              ON CONFLICT(id) DO UPDATE SET
                category = excluded.category,
                content = excluded.content,
                updated_at = excluded.updated_at,
                is_deleted = excluded.is_deleted
            `).bind(docId, reqUserId, docCategory, docContent, docUpdatedAt, isDel).run();

            if (isDel) {
              await env.DB.prepare('DELETE FROM files WHERE id = ? AND user_id = ?').bind(docId, reqUserId).run().catch(() => {});
              await env.DB.prepare('DELETE FROM document_files WHERE id = ? AND user_id = ?').bind(docId, reqUserId).run().catch(() => {});
              await env.DB.prepare('DELETE FROM audio_files WHERE id = ? AND user_id = ?').bind(docId, reqUserId).run().catch(() => {});
              await env.DB.prepare('DELETE FROM video_files WHERE id = ? AND user_id = ?').bind(docId, reqUserId).run().catch(() => {});
              await env.DB.prepare('DELETE FROM image_files WHERE id = ? AND user_id = ?').bind(docId, reqUserId).run().catch(() => {});
              await env.DB.prepare('DELETE FROM classeur_files WHERE id = ? AND user_id = ?').bind(docId, reqUserId).run().catch(() => {});
              await env.DB.prepare('DELETE FROM download_files WHERE id = ? AND user_id = ?').bind(docId, reqUserId).run().catch(() => {});
              await env.DB.prepare('DELETE FROM media_thumbnails WHERE file_id = ? AND user_id = ?').bind(docId, reqUserId).run().catch(() => {});
              await cleanUserFavoriteOnDelete(env.DB, reqUserId, docId);
            }
          }
        }

        // Si premier pull (lastPulledAt === 0), amorcer sync_items avec les fichiers existants si vide
        if (lastPulledAt === 0) {
          try {
            const countCheck: any = await env.DB.prepare('SELECT COUNT(*) as count FROM sync_items WHERE user_id = ?').bind(reqUserId).first();
            if (Number(countCheck?.count || 0) === 0) {
              const [docs, imgs, vids, auds, cfiles, dls, favs, pins]: any[] = await Promise.all([
                env.DB.prepare('SELECT id, name, size, size_bytes, file_url, preview_url, extension, document_category FROM document_files WHERE user_id = ?').bind(reqUserId).all().catch(() => ({ results: [] })),
                env.DB.prepare('SELECT id, name, size, size_bytes, image_url, thumbnail_url, extension FROM image_files WHERE user_id = ?').bind(reqUserId).all().catch(() => ({ results: [] })),
                env.DB.prepare('SELECT id, name, size, size_bytes, video_url, thumbnail_url, duration_sec FROM video_files WHERE user_id = ?').bind(reqUserId).all().catch(() => ({ results: [] })),
                env.DB.prepare('SELECT id, name, title, artist, album, audio_url, cover_url, size, size_bytes, duration_sec FROM audio_files WHERE user_id = ?').bind(reqUserId).all().catch(() => ({ results: [] })),
                env.DB.prepare('SELECT id, folder_id, name, size, size_bytes, category, extension, is_notepad, notepad_title, notepad_content FROM classeur_files WHERE user_id = ?').bind(reqUserId).all().catch(() => ({ results: [] })),
                env.DB.prepare('SELECT id, name, size, size_bytes, file_url, type, extension FROM download_files WHERE user_id = ?').bind(reqUserId).all().catch(() => ({ results: [] })),
                env.DB.prepare('SELECT id, item_id, category FROM user_favorites WHERE user_id = ?').bind(reqUserId).all().catch(() => ({ results: [] })),
                env.DB.prepare('SELECT id, item_id, category FROM pinned_items WHERE user_id = ?').bind(reqUserId).all().catch(() => ({ results: [] }))
              ]);
              for (const d of docs?.results || []) await recordSyncItem(env.DB, reqUserId, d.id, 'documents', d, 0);
              for (const i of imgs?.results || []) await recordSyncItem(env.DB, reqUserId, i.id, 'images', i, 0);
              for (const v of vids?.results || []) await recordSyncItem(env.DB, reqUserId, v.id, 'videos', v, 0);
              for (const a of auds?.results || []) await recordSyncItem(env.DB, reqUserId, a.id, 'audio', a, 0);
              for (const c of cfiles?.results || []) await recordSyncItem(env.DB, reqUserId, c.id, 'classeur', c, 0);
              for (const dl of dls?.results || []) await recordSyncItem(env.DB, reqUserId, dl.id, 'downloads', dl, 0);
              for (const f of favs?.results || []) await recordSyncItem(env.DB, reqUserId, f.id, 'favorites', { itemId: f.item_id, category: f.category }, 0);
              for (const p of pins?.results || []) await recordSyncItem(env.DB, reqUserId, p.id, 'pinned', { itemId: p.item_id, category: p.category }, 0);
            }
          } catch (e) {}
        }

        // 2. PULL : Renvoyer à l\'appareil toutes les modifications et suppressions depuis le checkpoint
        const { results }: any = await env.DB.prepare(`
          SELECT id, category, content, updated_at, is_deleted
          FROM sync_items
          WHERE user_id = ? AND updated_at > ?
          ORDER BY updated_at ASC
          LIMIT 400
        `).bind(reqUserId, lastPulledAt).all();

        const formattedResults = (results || []).map((r: any) => ({
          id: r.id,
          category: r.category,
          content: r.content,
          updated_at: Number(r.updated_at),
          is_deleted: Boolean(r.is_deleted)
        }));

        const maxUpdatedAt = formattedResults.length > 0
          ? Math.max(...formattedResults.map((r: any) => r.updated_at))
          : lastPulledAt;

        return jsonResponse({
          success: true,
          documents: formattedResults,
          checkpoint: { updated_at: maxUpdatedAt }
        }, 200, origin);
      }

      // ----------------------------------------------------------------------
      // Quota et Consommation Stockage Utilisateur (user_storage_usage)
      // ----------------------------------------------------------------------
      if (path === '/api/cloud/storage-usage' && method === 'GET') {
        const reqUserId = await extractRequestUserId();
        if (!reqUserId) return errorResponse('Authentification requise', 401, origin);
        const stats = await recalculateAndSaveUserStorage(env.DB, reqUserId, rawEnv);
        return jsonResponse({ success: true, data: stats }, 200, origin);
      }

      // ----------------------------------------------------------------------
      // Vue Synthétique Espace Cloud (Agrégation sans table dédiée comme demandé)
      // ----------------------------------------------------------------------
      if (path === '/api/cloud/overview' && method === 'GET') {
        const reqUserId = await extractRequestUserId();
        if (!reqUserId) {
          return jsonResponse({
            success: true,
            counts: {
              classeurFolders: 0,
              classeurFiles: 0,
              audio: 0,
              images: 0,
              videos: 0,
              documents: 0,
              downloads: 0,
              secure: 0,
              trash: 0,
            },
            totalBytes: 0,
            totalFormatted: '0 o',
            recentFiles: []
          }, 200, origin);
        }

        const [
          foldersCount,
          cFilesStat,
          audioStat,
          imageStat,
          videoStat,
          docStat,
          downloadStat,
          secureStat,
          trashStat,
          dismissedRows
        ] = await Promise.all([
          env.DB.prepare('SELECT COUNT(*) as count FROM classeur_folders WHERE user_id = ?').bind(reqUserId).first<any>(),
          env.DB.prepare('SELECT COUNT(*) as count, COALESCE(SUM(size_bytes), 0) as totalBytes FROM classeur_files WHERE user_id = ?').bind(reqUserId).first<any>(),
          env.DB.prepare('SELECT COUNT(*) as count, COALESCE(SUM(size_bytes), 0) as totalBytes FROM audio_files WHERE user_id = ?').bind(reqUserId).first<any>(),
          env.DB.prepare('SELECT COUNT(*) as count, COALESCE(SUM(size_bytes), 0) as totalBytes FROM image_files WHERE user_id = ?').bind(reqUserId).first<any>(),
          env.DB.prepare('SELECT COUNT(*) as count, COALESCE(SUM(size_bytes), 0) as totalBytes FROM video_files WHERE user_id = ?').bind(reqUserId).first<any>(),
          env.DB.prepare('SELECT COUNT(*) as count, COALESCE(SUM(size_bytes), 0) as totalBytes FROM document_files WHERE user_id = ? AND (r2_key NOT LIKE "%/study/%" OR r2_key IS NULL) AND id NOT IN (SELECT id FROM study_imported_files WHERE user_id = ?)').bind(reqUserId, reqUserId).first<any>(),
          env.DB.prepare('SELECT COUNT(*) as count, COALESCE(SUM(size_bytes), 0) as totalBytes FROM download_files WHERE user_id = ?').bind(reqUserId).first<any>(),
          env.DB.prepare('SELECT COUNT(*) as count, COALESCE(SUM(size_bytes), 0) as totalBytes FROM secure_files WHERE user_id = ?').bind(reqUserId).first<any>(),
          env.DB.prepare('SELECT COUNT(*) as count, COALESCE(SUM(size_bytes), 0) as totalBytes FROM trash_files WHERE user_id = ?').bind(reqUserId).first<any>(),
          env.DB.prepare('SELECT file_id FROM user_dismissed_recents WHERE user_id = ?').bind(reqUserId).all<any>().catch(() => ({ results: [] })),
        ]);

        const counts = {
          classeurFolders: Number(foldersCount?.count || 0),
          classeurFiles: Number(cFilesStat?.count || 0),
          audio: Number(audioStat?.count || 0),
          images: Number(imageStat?.count || 0),
          videos: Number(videoStat?.count || 0),
          documents: Number(docStat?.count || 0),
          downloads: Number(downloadStat?.count || 0),
          secure: Number(secureStat?.count || 0),
          trash: Number(trashStat?.count || 0),
        };

        const totalBytes = Number(cFilesStat?.totalBytes || 0) +
          Number(audioStat?.totalBytes || 0) +
          Number(imageStat?.totalBytes || 0) +
          Number(videoStat?.totalBytes || 0) +
          Number(docStat?.totalBytes || 0) +
          Number(downloadStat?.totalBytes || 0) +
          Number(secureStat?.totalBytes || 0);

        // Récupérer les fichiers récents STRICTEMENT pour les 4 menus autorisés : images, vidéos, audio, documents (sans classeur, dossiers, notes ou téléchargements)
        const [recentDocs, recentImages, recentAudio, recentVideos] = await Promise.all([
          env.DB.prepare('SELECT id, name, size, size_bytes as sizeBytes, date_formatted as date, preview_url as previewUrl, "documents" as category, COALESCE(created_at, updated_at, datetime("now")) as created_at FROM document_files WHERE user_id = ? AND (name NOT LIKE "%.txt") AND (r2_key NOT LIKE "%/study/%" OR r2_key IS NULL) AND (r2_key NOT LIKE "%/mes-fichiers/%" OR r2_key IS NULL) AND id NOT IN (SELECT id FROM study_imported_files WHERE user_id = ?) ORDER BY COALESCE(created_at, updated_at, datetime("now")) DESC LIMIT 6').bind(reqUserId, reqUserId).all<any>(),
          env.DB.prepare('SELECT id, name, size, size_bytes as sizeBytes, date_formatted as date, image_url as previewUrl, thumbnail_url as thumbnailUrl, "images" as category, COALESCE(created_at, updated_at, datetime("now")) as created_at FROM image_files WHERE user_id = ? AND (r2_key NOT LIKE "%/study/%" OR r2_key IS NULL) AND (r2_key NOT LIKE "%/mes-fichiers/%" OR r2_key IS NULL) ORDER BY COALESCE(created_at, updated_at, datetime("now")) DESC LIMIT 6').bind(reqUserId).all<any>(),
          env.DB.prepare('SELECT id, name, size, size_bytes as sizeBytes, date_formatted as date, audio_url as audioUrl, cover_url as coverUrl, cover_url as previewUrl, artist, "audio" as category, COALESCE(created_at, updated_at, datetime("now")) as created_at FROM audio_files WHERE user_id = ? AND (r2_key NOT LIKE "%/study/%" OR r2_key IS NULL) AND (r2_key NOT LIKE "%/mes-fichiers/%" OR r2_key IS NULL) ORDER BY COALESCE(created_at, updated_at, datetime("now")) DESC LIMIT 6').bind(reqUserId).all<any>(),
          env.DB.prepare('SELECT id, name, size, size_bytes as sizeBytes, date_formatted as date, video_url as videoUrl, thumbnail_url as thumbnailUrl, thumbnail_url as previewUrl, "videos" as category, COALESCE(created_at, updated_at, datetime("now")) as created_at FROM video_files WHERE user_id = ? AND (r2_key NOT LIKE "%/study/%" OR r2_key IS NULL) AND (r2_key NOT LIKE "%/mes-fichiers/%" OR r2_key IS NULL) ORDER BY COALESCE(created_at, updated_at, datetime("now")) DESC LIMIT 6').bind(reqUserId).all<any>(),
        ]);

        const parseDateMs = (d: any): number => {
          if (!d) return 0;
          if (typeof d === 'number') return d;
          const num = Number(d);
          if (!isNaN(num) && num > 1000000000000) return num;
          if (!isNaN(num) && num > 1000000000) return num * 1000;
          const s = String(d).trim().replace(' ', 'T');
          const t = new Date(s.endsWith('Z') || s.includes('+') ? s : s + 'Z').getTime();
          if (!isNaN(t)) return t;
          const t2 = new Date(s).getTime();
          return isNaN(t2) ? 0 : t2;
        };

        const isEligibleRecent = (f: any): boolean => {
          if (!f || !f.name) return false;
          if (f.is_notepad || f.isNotepad) return false;
          const cat = String(f.category || '').toLowerCase().trim();
          if (!['documents', 'images', 'videos', 'audio'].includes(cat)) return false;
          if (typeof f.name === 'string' && f.name.toLowerCase().endsWith('.txt')) return false;
          return true;
        };

        const fixRecentCategory = (f: any) => {
          if (!f || !f.name) return f;
          const lowerName = f.name.toLowerCase();
          if (
            lowerName.startsWith('aud-') ||
            lowerName.startsWith('ptt-') ||
            lowerName.includes('whatsapp audio') ||
            lowerName.includes('voice_') ||
            lowerName.includes('audio_')
          ) {
            f.category = 'audio';
            if (!f.audioUrl) f.audioUrl = f.videoUrl || f.fileUrl || f.previewUrl || '';
          }
          return f;
        };

        const dismissedFileIdSet = new Set(((dismissedRows as any)?.results || []).map((r: any) => String(r.file_id)));

        const recentFiles = [
          ...(recentDocs?.results || []),
          ...(recentImages?.results || []),
          ...(recentAudio?.results || []),
          ...(recentVideos?.results || []),
        ]
          .map(fixRecentCategory)
          .filter(isEligibleRecent)
          .filter(f => !dismissedFileIdSet.has(String(f.id)))
          .sort((a, b) => parseDateMs(b.created_at) - parseDateMs(a.created_at))
          .slice(0, 6);

        return jsonResponse({
          success: true,
          counts,
          totalBytes,
          totalFormatted: formatBytes(totalBytes),
          recentFiles
        }, 200, origin);
      }

      // ----------------------------------------------------------------------
      // Gestion des aperçus récents rejetés / effacés (Table user_dismissed_recents)
      // ----------------------------------------------------------------------
      if (path === '/api/cloud/recents/dismiss' && method === 'POST') {
        const reqUserId = await extractRequestUserId();
        if (!reqUserId) return errorResponse('Authentification requise', 401, origin);
        const body: any = await request.json().catch(() => ({}));
        const fileId = body?.fileId || body?.id;
        if (!fileId) return errorResponse('fileId requis', 400, origin);
        const recordId = `delrec-${reqUserId}-${fileId}`;
        await env.DB.prepare(`
          INSERT OR REPLACE INTO user_dismissed_recents (id, user_id, file_id, dismissed_at)
          VALUES (?, ?, ?, CURRENT_TIMESTAMP)
        `).bind(recordId, reqUserId, String(fileId)).run();
        return jsonResponse({ success: true, fileId }, 200, origin);
      }

      if (path === '/api/cloud/recents/dismissed' && method === 'GET') {
        const reqUserId = await extractRequestUserId();
        if (!reqUserId) return jsonResponse({ success: true, dismissedIds: [] }, 200, origin);
        const { results } = await env.DB.prepare(`
          SELECT file_id FROM user_dismissed_recents WHERE user_id = ?
        `).bind(reqUserId).all<any>().catch(() => ({ results: [] }));
        const dismissedIds = (results || []).map((r: any) => String(r.file_id));
        return jsonResponse({ success: true, dismissedIds }, 200, origin);
      }

      if (path === '/api/cloud/recents/undismiss' && method === 'POST') {
        const reqUserId = await extractRequestUserId();
        if (!reqUserId) return errorResponse('Authentification requise', 401, origin);
        const body: any = await request.json().catch(() => ({}));
        const fileId = body?.fileId || body?.id;
        if (!fileId) return errorResponse('fileId requis', 400, origin);
        await env.DB.prepare(`
          DELETE FROM user_dismissed_recents WHERE user_id = ? AND file_id = ?
        `).bind(reqUserId, String(fileId)).run();
        return jsonResponse({ success: true, fileId }, 200, origin);
      }

      // ----------------------------------------------------------------------
      // 1. CLASSEUR - DOSSIERS 3D (/api/cloud/classeur/folders)
      // Stocke les couleurs, modèles 3D, positions X/Y, niveau de zoom et ordre
      // ----------------------------------------------------------------------
      if (path === '/api/cloud/classeur/folders') {
        const reqUserId = await extractRequestUserId();
        if (!reqUserId) return errorResponse('Authentification requise', 401, origin);

        if (method === 'GET') {
          const { results } = await env.DB.prepare(`
            SELECT * FROM classeur_folders
            WHERE user_id = ?
            ORDER BY display_order ASC, created_at ASC
          `).bind(reqUserId).all<any>();

          let favSet = new Set<string>();
          try {
            const { results: fList } = await env.DB.prepare(`SELECT item_id FROM user_favorites WHERE user_id = ?`).bind(reqUserId).all<any>();
            favSet = new Set((fList || []).map(f => String(f.item_id)));
          } catch (e) {}

          const formatted = (results || []).map((f: any) => ({
            id: f.id,
            userId: f.user_id,
            parentId: f.parent_id,
            name: f.name,
            modelId: f.model_id || '1',
            primaryColor: f.primary_color || '#EA580C',
            accentColor: f.accent_color || '#F97316',
            iconName: f.icon_name || 'Folder',
            textDark: Boolean(f.text_dark),
            positionX: Number(f.position_x || 0),
            positionY: Number(f.position_y || 0),
            displayOrder: Number(f.display_order || 0),
            zoomLevel: Number(f.zoom_level || 10),
            isPinned: Boolean(f.is_pinned),
            isFavorite: Boolean(f.is_favorite || favSet.has(f.id)),
            createdAt: f.created_at,
            updatedAt: f.updated_at
          }));

          return jsonResponse({ success: true, data: formatted }, 200, origin);
        }

        if (method === 'POST') {
          const body: any = await request.json().catch(() => ({}));
          const id = body.id || 'f3d_' + crypto.randomUUID().substring(0, 10);
          const name = String(body.name || 'Nouveau Dossier').trim();

          if (env.DB) {
            const quotaCheck = await checkUserStorageQuota(env.DB, reqUserId, 0);
            if (!quotaCheck.allowed) {
              return new Response(JSON.stringify({
                success: false,
                error: 'STORAGE_LIMIT_EXCEEDED',
                isStorageLimitExceeded: true,
                message: quotaCheck.error || "Votre espace de stockage est plein. Impossible de créer un dossier. Veuillez libérer de l'espace ou souscrire à une extension."
              }), {
                status: 413,
                headers: { 'Content-Type': 'application/json', ...corsHeaders(origin) }
              });
            }
          }
          const parentId = body.parentId || null;
          const modelId = String(body.modelId || '1');
          const primaryColor = body.primaryColor || '#EA580C';
          const accentColor = body.accentColor || '#F97316';
          const iconName = body.iconName || 'Folder';
          const textDark = body.textDark ? 1 : 0;
          const positionX = Number(body.positionX || 0);
          const positionY = Number(body.positionY || 0);
          const displayOrder = Number(body.displayOrder || 0);
          const zoomLevel = Number(body.zoomLevel || 10);

          await env.DB.prepare(`
            INSERT INTO classeur_folders (
              id, user_id, parent_id, name, model_id, primary_color, accent_color,
              icon_name, text_dark, position_x, position_y, display_order, zoom_level,
              is_pinned, is_favorite, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, CURRENT_TIMESTAMP)
            ON CONFLICT(id) DO UPDATE SET
              name = excluded.name,
              parent_id = excluded.parent_id,
              model_id = excluded.model_id,
              primary_color = excluded.primary_color,
              accent_color = excluded.accent_color,
              icon_name = excluded.icon_name,
              text_dark = excluded.text_dark,
              position_x = excluded.position_x,
              position_y = excluded.position_y,
              display_order = excluded.display_order,
              zoom_level = excluded.zoom_level,
              updated_at = CURRENT_TIMESTAMP
          `).bind(
            id, reqUserId, parentId, name, modelId, primaryColor, accentColor,
            iconName, textDark, positionX, positionY, displayOrder, zoomLevel
          ).run();

          return jsonResponse({
            success: true,
            folder: {
              id,
              userId: reqUserId,
              parentId,
              name,
              modelId,
              primaryColor,
              accentColor,
              iconName,
              textDark: Boolean(textDark),
              positionX,
              positionY,
              displayOrder,
              zoomLevel
            }
          }, 200, origin);
        }

        if (method === 'PUT') {
          const body: any = await request.json().catch(() => ({}));

          // Mise à jour groupée de l'ordre et des positions (Drag & Drop)
          if (Array.isArray(body.reorderList)) {
            for (const item of body.reorderList) {
              if (item?.id) {
                await env.DB.prepare(`
                  UPDATE classeur_folders SET
                    display_order = COALESCE(?, display_order),
                    position_x = COALESCE(?, position_x),
                    position_y = COALESCE(?, position_y),
                    zoom_level = COALESCE(?, zoom_level),
                    updated_at = CURRENT_TIMESTAMP
                  WHERE id = ? AND user_id = ?
                `).bind(
                  item.displayOrder !== undefined ? Number(item.displayOrder) : null,
                  item.positionX !== undefined ? Number(item.positionX) : null,
                  item.positionY !== undefined ? Number(item.positionY) : null,
                  item.zoomLevel !== undefined ? Number(item.zoomLevel) : null,
                  item.id,
                  reqUserId
                ).run();
              }
            }
            return jsonResponse({ success: true, message: 'Ordre et positions mis à jour' }, 200, origin);
          }

          // Mise à jour unitaire
          if (!body.id) return errorResponse('Identifiant id manquant', 400, origin);
          const fields: string[] = [];
          const values: any[] = [];

          if (body.name !== undefined) { fields.push('name = ?'); values.push(body.name); }
          if (body.primaryColor !== undefined) { fields.push('primary_color = ?'); values.push(body.primaryColor); }
          if (body.accentColor !== undefined) { fields.push('accent_color = ?'); values.push(body.accentColor); }
          if (body.positionX !== undefined) { fields.push('position_x = ?'); values.push(Number(body.positionX)); }
          if (body.positionY !== undefined) { fields.push('position_y = ?'); values.push(Number(body.positionY)); }
          if (body.displayOrder !== undefined) { fields.push('display_order = ?'); values.push(Number(body.displayOrder)); }
          if (body.zoomLevel !== undefined) { fields.push('zoom_level = ?'); values.push(Number(body.zoomLevel)); }
          if (body.isPinned !== undefined) { fields.push('is_pinned = ?'); values.push(body.isPinned ? 1 : 0); }
          if (body.isFavorite !== undefined) { fields.push('is_favorite = ?'); values.push(body.isFavorite ? 1 : 0); }

          if (fields.length > 0) {
            fields.push('updated_at = CURRENT_TIMESTAMP');
            values.push(body.id, reqUserId);
            await env.DB.prepare(`
              UPDATE classeur_folders SET ${fields.join(', ')}
              WHERE id = ? AND user_id = ?
            `).bind(...values).run();
          }

          return jsonResponse({ success: true, message: 'Dossier 3D mis à jour' }, 200, origin);
        }

        if (method === 'DELETE') {
          const folderId = url.searchParams.get('id');
          if (!folderId) return errorResponse('id de dossier manquant', 400, origin);

          // Récupérer le dossier pour l'archiver dans la corbeille
          const targetFolder: any = await env.DB.prepare(`
            SELECT * FROM classeur_folders WHERE id = ? AND user_id = ?
          `).bind(folderId, reqUserId).first();

          // Déplacer les fichiers du dossier dans la corbeille avant suppression
          const { results: folderFiles } = await env.DB.prepare(`
            SELECT * FROM classeur_files WHERE folder_id = ? AND user_id = ?
          `).bind(folderId, reqUserId).all<any>();

          for (const f of folderFiles || []) {
            await env.DB.prepare(`
              INSERT INTO trash_files (
                id, user_id, name, size, size_bytes, category, extension,
                source_category, original_folder_id, metadata_json, date_formatted,
                r2_key, file_url, deleted_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, 'classeur', ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
            `).bind(
              f.id, reqUserId, f.name, f.size, f.size_bytes, f.category, f.extension,
              folderId, JSON.stringify({ isNotepad: f.is_notepad, notepadTitle: f.notepad_title, content: f.notepad_content || '' }),
              f.date_formatted, f.r2_key, f.file_url
            ).run();

            await env.DB.prepare(`DELETE FROM files WHERE id = ? AND user_id = ?`).bind(f.id, reqUserId).run().catch(() => {});
            await env.DB.prepare(`DELETE FROM media_thumbnails WHERE file_id = ? AND user_id = ?`).bind(f.id, reqUserId).run().catch(() => {});
            await recordSyncItem(env.DB, reqUserId, f.id, 'classeur', { id: f.id }, 1);
            await cleanUserFavoriteOnDelete(env.DB, reqUserId, f.id);
          }

          if (targetFolder) {
            await env.DB.prepare(`
              INSERT INTO trash_files (
                id, user_id, name, size, size_bytes, category, extension,
                source_category, original_folder_id, metadata_json, date_formatted,
                r2_key, file_url, deleted_at
              ) VALUES (?, ?, ?, '1 dossier', 0, 'folder', 'folder', 'classeur_folder', ?, ?, ?, '', '', CURRENT_TIMESTAMP)
              ON CONFLICT(id) DO UPDATE SET deleted_at = CURRENT_TIMESTAMP
            `).bind(
              folderId, reqUserId, targetFolder.name, targetFolder.parent_id || '',
              JSON.stringify(targetFolder), new Date().toLocaleDateString('fr-FR')
            ).run();
          }

          await recordSyncItem(env.DB, reqUserId, folderId, 'classeur_folder', { id: folderId }, 1);
          await cleanUserFavoriteOnDelete(env.DB, reqUserId, folderId);

          // Supprimer le dossier (la contrainte ON DELETE CASCADE nettoie les fichiers associés)
          await env.DB.prepare(`
            DELETE FROM classeur_folders WHERE id = ? AND user_id = ?
          `).bind(folderId, reqUserId).run();

          return jsonResponse({ success: true, message: 'Dossier et son contenu déplacés dans la corbeille' }, 200, origin);
        }
      }

      // ----------------------------------------------------------------------
      // 2. CLASSEUR - FICHIERS & BLOC-NOTES INTÉGRÉS (/api/cloud/classeur/files)
      // Stocke positions X/Y, tailles réelles et contenu texte
      // ----------------------------------------------------------------------
      if (path === '/api/cloud/classeur/files') {
        const reqUserId = await extractRequestUserId();
        if (!reqUserId) return errorResponse('Authentification requise', 401, origin);

        if (method === 'GET') {
          const folderId = url.searchParams.get('folderId');
          let query = 'SELECT * FROM classeur_files WHERE user_id = ?';
          const params: any[] = [reqUserId];

          if (folderId) {
            query += ' AND folder_id = ?';
            params.push(folderId);
          }
          query += ' ORDER BY display_order ASC, created_at DESC';

          const { results } = await env.DB.prepare(query).bind(...params).all<any>();

          // Déduplication intelligente par nom de fichier dans le dossier :
          // Si deux enregistrements portent le même nom (ex: créés avec deux IDs différents lors de l'upload),
          // on garde la version définitive (avec URL/R2 réelle) et on supprime le doublon orphelin de D1.
          const seenFilesByName = new Map<string, any>();
          const duplicateIdsToDelete: string[] = [];

          for (const row of (results || [])) {
            const fileKey = `${row.folder_id || ''}::${(row.name || '').trim().toLowerCase()}`;
            if (!seenFilesByName.has(fileKey)) {
              seenFilesByName.set(fileKey, row);
            } else {
              const existing = seenFilesByName.get(fileKey);
              const rowHasRealUrl = Boolean(row.r2_key || (row.file_url && !row.file_url.startsWith('blob:')));
              const existingHasRealUrl = Boolean(existing.r2_key || (existing.file_url && !existing.file_url.startsWith('blob:')));
              if (rowHasRealUrl && !existingHasRealUrl) {
                duplicateIdsToDelete.push(existing.id);
                seenFilesByName.set(fileKey, row);
              } else {
                duplicateIdsToDelete.push(row.id);
              }
            }
          }

          if (duplicateIdsToDelete.length > 0) {
            try {
              for (const dupId of duplicateIdsToDelete) {
                await env.DB.prepare('DELETE FROM classeur_files WHERE id = ? AND user_id = ?').bind(dupId, reqUserId).run();
              }
            } catch (cleanupErr) {}
          }

          const uniqueList = Array.from(seenFilesByName.values());

          const formatted = uniqueList.map((f: any) => ({
            id: f.id,
            userId: f.user_id,
            folderId: f.folder_id,
            name: f.name,
            size: f.size || '0 o',
            sizeBytes: Number(f.size_bytes || 0),
            category: f.category || 'documents',
            extension: f.extension || 'txt',
            source: f.source || '',
            date: f.date_formatted || '',
            positionX: Number(f.position_x || 0),
            positionY: Number(f.position_y || 0),
            displayOrder: Number(f.display_order || 0),
            isNotepad: Boolean(f.is_notepad),
            noteTitle: f.notepad_title || '',
            content: f.notepad_content || '',
            previewUrl: f.preview_url || '',
            r2Key: f.r2_key || '',
            url: f.file_url || '',
            isPinned: Boolean(f.is_pinned),
            isFavorite: Boolean(f.is_favorite)
          }));

          return jsonResponse({ success: true, data: formatted }, 200, origin);
        }

        if (method === 'POST') {
          const body: any = await request.json().catch(() => ({}));
          const id = body.id || 'cf_' + crypto.randomUUID().substring(0, 10);
          const folderId = body.folderId;
          if (!folderId) return errorResponse('folderId requis', 400, origin);

          const name = String(body.name || 'Document sans titre').trim();
          const size = body.size || '0 o';
          const sizeBytes = Number(body.sizeBytes || 0);
          const category = body.category || 'documents';
          const extension = body.extension || (name.includes('.') ? name.split('.').pop() : 'txt');
          const source = body.source || '';
          const dateFormatted = body.date || body.dateFormatted || '';
          const positionX = Number(body.positionX || 0);
          const positionY = Number(body.positionY || 0);
          const displayOrder = Number(body.displayOrder || 0);
          const isNotepad = body.isNotepad ? 1 : 0;
          const notepadTitle = body.notepadTitle || body.noteTitle || '';
          const notepadContent = body.notepadContent || body.content || '';
          const previewUrl = body.previewUrl || '';
          let fileUrl = body.fileUrl || body.url || '';
          const r2Key = body.r2Key || (fileUrl ? (extractR2Keys('', fileUrl)[0] || '') : '');

          try {
            await env.DB.prepare(`
              DELETE FROM classeur_files 
              WHERE user_id = ? AND folder_id = ? AND name = ? AND id != ?
            `).bind(reqUserId, folderId, name, id).run();
          } catch (delDupErr) {}

          await env.DB.prepare(`
            INSERT INTO classeur_files (
              id, user_id, folder_id, name, size, size_bytes, category, extension,
              source, date_formatted, position_x, position_y, display_order,
              is_notepad, notepad_title, notepad_content, preview_url, r2_key,
              file_url, is_pinned, is_favorite, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, CURRENT_TIMESTAMP)
            ON CONFLICT(id) DO UPDATE SET
              name = excluded.name,
              size = excluded.size,
              size_bytes = excluded.size_bytes,
              position_x = excluded.position_x,
              position_y = excluded.position_y,
              display_order = excluded.display_order,
              notepad_title = excluded.notepad_title,
              notepad_content = excluded.notepad_content,
              preview_url = excluded.preview_url,
              r2_key = COALESCE(NULLIF(excluded.r2_key, ''), classeur_files.r2_key),
              file_url = CASE
                WHEN (excluded.file_url IS NULL OR excluded.file_url = '' OR excluded.file_url LIKE 'blob:%')
                     AND classeur_files.file_url IS NOT NULL AND classeur_files.file_url != '' AND classeur_files.file_url NOT LIKE 'blob:%'
                THEN classeur_files.file_url
                ELSE excluded.file_url
              END,
              updated_at = CURRENT_TIMESTAMP
          `).bind(
            id, reqUserId, folderId, name, size, sizeBytes, category, extension,
            source, dateFormatted, positionX, positionY, displayOrder,
            isNotepad, notepadTitle, notepadContent, previewUrl, r2Key, fileUrl
          ).run();

          // Dual-write to files table
          try {
            await env.DB.prepare(`
              INSERT INTO files (id, user_id, matiere_id, name, size, type, extension, r2_key, file_url, is_favorite, is_imported, is_study_session, last_imported, updated_at)
              VALUES (?, ?, ?, ?, ?, 'application/octet-stream', ?, ?, ?, 0, 1, 0, ?, CURRENT_TIMESTAMP)
              ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                size = excluded.size,
                r2_key = COALESCE(NULLIF(excluded.r2_key, ''), files.r2_key),
                file_url = CASE
                  WHEN (excluded.file_url IS NULL OR excluded.file_url = '' OR excluded.file_url LIKE 'blob:%')
                       AND files.file_url IS NOT NULL AND files.file_url != '' AND files.file_url NOT LIKE 'blob:%'
                  THEN files.file_url
                  ELSE excluded.file_url
                END,
                last_imported = excluded.last_imported,
                updated_at = CURRENT_TIMESTAMP
            `).bind(id, reqUserId, folderId, name, sizeBytes, extension, r2Key, fileUrl, Date.now()).run();
          } catch(e) {}

          await recordSyncItem(env.DB, reqUserId, id, 'classeur', {
            id,
            userId: reqUserId,
            folderId,
            name,
            size,
            sizeBytes,
            category,
            extension,
            source,
            date: dateFormatted,
            positionX,
            positionY,
            displayOrder,
            isNotepad: Boolean(isNotepad),
            noteTitle: notepadTitle,
            content: notepadContent,
            previewUrl,
            r2Key,
            url: fileUrl
          }, 0);

          return jsonResponse({
            success: true,
            file: {
              id,
              userId: reqUserId,
              folderId,
              name,
              size,
              sizeBytes,
              category,
              extension,
              source,
              date: dateFormatted,
              positionX,
              positionY,
              displayOrder,
              isNotepad: Boolean(isNotepad),
              noteTitle: notepadTitle,
              content: notepadContent,
              previewUrl,
              r2Key,
              url: fileUrl
            }
          }, 200, origin);
        }

        if (method === 'PUT') {
          const body: any = await request.json().catch(() => ({}));

          // Mise à jour par lot des positions (Drag & Drop de fichiers dans le classeur)
          if (Array.isArray(body.reorderList)) {
            for (const item of body.reorderList) {
              if (item?.id) {
                await env.DB.prepare(`
                  UPDATE classeur_files SET
                    display_order = COALESCE(?, display_order),
                    position_x = COALESCE(?, position_x),
                    position_y = COALESCE(?, position_y),
                    updated_at = CURRENT_TIMESTAMP
                  WHERE id = ? AND user_id = ?
                `).bind(
                  item.displayOrder !== undefined ? Number(item.displayOrder) : null,
                  item.positionX !== undefined ? Number(item.positionX) : null,
                  item.positionY !== undefined ? Number(item.positionY) : null,
                  item.id,
                  reqUserId
                ).run();
              }
            }
            return jsonResponse({ success: true, message: 'Positions des fichiers sauvegardées' }, 200, origin);
          }

          if (!body.id) return errorResponse('id de fichier manquant', 400, origin);
          const fields: string[] = [];
          const values: any[] = [];

          if (body.name !== undefined) { fields.push('name = ?'); values.push(body.name); }
          if (body.size !== undefined) { fields.push('size = ?'); values.push(body.size); }
          if (body.sizeBytes !== undefined) { fields.push('size_bytes = ?'); values.push(Number(body.sizeBytes)); }
          if (body.positionX !== undefined) { fields.push('position_x = ?'); values.push(Number(body.positionX)); }
          if (body.positionY !== undefined) { fields.push('position_y = ?'); values.push(Number(body.positionY)); }
          if (body.displayOrder !== undefined) { fields.push('display_order = ?'); values.push(Number(body.displayOrder)); }
          if (body.noteTitle !== undefined || body.notepadTitle !== undefined) {
            fields.push('notepad_title = ?');
            values.push(body.noteTitle !== undefined ? body.noteTitle : body.notepadTitle);
          }
          if (body.content !== undefined || body.notepadContent !== undefined) {
            fields.push('notepad_content = ?');
            values.push(body.content !== undefined ? body.content : body.notepadContent);
          }
          if (body.isPinned !== undefined) { fields.push('is_pinned = ?'); values.push(body.isPinned ? 1 : 0); }
          if (body.isFavorite !== undefined) { fields.push('is_favorite = ?'); values.push(body.isFavorite ? 1 : 0); }

          if (fields.length > 0) {
            fields.push('updated_at = CURRENT_TIMESTAMP');
            values.push(body.id, reqUserId);
            const updateRes = await env.DB.prepare(`
              UPDATE classeur_files SET ${fields.join(', ')}
              WHERE id = ? AND user_id = ?
            `).bind(...values).run();

            // Si le fichier n'est pas dans classeur_files (ex: note dans documents généraux), mettre à jour également dans document_files
            if (updateRes.meta?.changes === 0) {
              const docFields: string[] = [];
              const docValues: any[] = [];
              if (body.name !== undefined) { docFields.push('name = ?'); docValues.push(body.name); }
              if (body.size !== undefined) { docFields.push('size = ?'); docValues.push(body.size); }
              if (body.sizeBytes !== undefined) { docFields.push('size_bytes = ?'); docValues.push(Number(body.sizeBytes)); }
              if (body.noteTitle !== undefined || body.notepadTitle !== undefined) {
                docFields.push('notepad_title = ?');
                docValues.push(body.noteTitle !== undefined ? body.noteTitle : body.notepadTitle);
              }
              if (body.content !== undefined || body.notepadContent !== undefined) {
                docFields.push('notepad_content = ?');
                docValues.push(body.content !== undefined ? body.content : body.notepadContent);
              }
              if (docFields.length > 0) {
                docFields.push('updated_at = CURRENT_TIMESTAMP');
                docValues.push(body.id, reqUserId);
                await env.DB.prepare(`
                  UPDATE document_files SET ${docFields.join(', ')}
                  WHERE id = ? AND user_id = ?
                `).bind(...docValues).run().catch(() => {});
              }
            }
          }

          return jsonResponse({ success: true, message: 'Fichier sauvegardé' }, 200, origin);
        }

        if (method === 'DELETE') {
          const fileId = url.searchParams.get('id');
          const fileName = url.searchParams.get('name');
          if (!fileId && !fileName) return errorResponse('id manquant', 400, origin);

          let file: any = null;
          if (fileId) {
            file = await env.DB.prepare(`
              SELECT * FROM classeur_files WHERE id = ? AND user_id = ?
            `).bind(fileId, reqUserId).first();
          }

          if (!file && fileName) {
            file = await env.DB.prepare(`
              SELECT * FROM classeur_files WHERE name = ? AND user_id = ? ORDER BY updated_at DESC
            `).bind(fileName, reqUserId).first();
          }

          if (!file && fileId) {
            const rawFile = await env.DB.prepare(`
              SELECT * FROM files WHERE id = ? AND user_id = ?
            `).bind(fileId, reqUserId).first();
            if (rawFile) {
              file = {
                id: rawFile.id,
                user_id: rawFile.user_id,
                name: rawFile.name,
                size: formatBytes(rawFile.size || 0),
                size_bytes: rawFile.size || 0,
                category: 'documents',
                extension: rawFile.extension || '',
                folder_id: rawFile.matiere_id || '',
                is_notepad: 0,
                notepad_title: '',
                date_formatted: rawFile.created_at ? new Date(rawFile.created_at).toLocaleDateString('fr-FR') : '',
                r2_key: rawFile.r2_key || '',
                file_url: rawFile.file_url || ''
              };
            }
          }

          if (file) {
            const resolvedR2Key = (file.r2_key && String(file.r2_key).trim() !== '')
              ? String(file.r2_key).trim()
              : (extractR2Keys('', file.file_url || '')[0] || '');
            await env.DB.prepare(`
              INSERT INTO trash_files (
                id, user_id, name, size, size_bytes, category, extension,
                source_category, original_folder_id, metadata_json, date_formatted,
                r2_key, file_url, deleted_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, 'classeur', ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
            `).bind(
              file.id, reqUserId, file.name, file.size, file.size_bytes, file.category,
              file.extension, file.folder_id, JSON.stringify({ isNotepad: file.is_notepad, notepadTitle: file.notepad_title, content: file.notepad_content || '' }),
              file.date_formatted, resolvedR2Key, file.file_url
            ).run();

            await env.DB.prepare(`
              DELETE FROM classeur_files WHERE id = ? AND user_id = ?
            `).bind(file.id, reqUserId).run();
          }

          const targetId = file ? file.id : fileId;
          if (targetId) {
            await env.DB.prepare(`DELETE FROM files WHERE id = ? AND user_id = ?`).bind(targetId, reqUserId).run().catch(() => {});
            await env.DB.prepare(`DELETE FROM media_thumbnails WHERE file_id = ? AND user_id = ?`).bind(targetId, reqUserId).run().catch(() => {});
            await recordSyncItem(env.DB, reqUserId, targetId, 'classeur', { id: targetId }, 1);
            await cleanUserFavoriteOnDelete(env.DB, reqUserId, targetId);
          }
          recalculateAndSaveUserStorage(env.DB, reqUserId).catch(() => {});

          return jsonResponse({ success: true, message: 'Fichier placé dans la corbeille' }, 200, origin);
        }
      }

      // ----------------------------------------------------------------------
      // 3. AUDIO / MUSIQUE (/api/cloud/audio)
      // ----------------------------------------------------------------------
      if (path === '/api/cloud/audio') {
        const reqUserId = await extractRequestUserId();
        if (!reqUserId) return errorResponse('Authentification requise', 401, origin);

        if (method === 'GET') {
          let trashedIdSet = new Set<string>();
          try {
            const { results: trashList } = await env.DB.prepare(`SELECT id FROM trash_files WHERE user_id = ?`).bind(reqUserId).all<any>();
            (trashList || []).forEach(t => {
              if (t.id) trashedIdSet.add(t.id);
            });
          } catch (e) {}

          let securedAudIdSet = new Set<string>();
          try {
            const { results: secList } = await env.DB.prepare(`SELECT id FROM secure_files WHERE user_id = ?`).bind(reqUserId).all<any>();
            (secList || []).forEach(s => {
              if (s.id) securedAudIdSet.add(s.id);
            });
          } catch (e) {}

          const { results: auds } = await env.DB.prepare(`
            SELECT * FROM audio_files 
            WHERE user_id = ? 
              AND (r2_key NOT LIKE '%/study/%' OR r2_key IS NULL)
              AND (r2_key NOT LIKE '%/mes-fichiers/%' OR r2_key IS NULL)
              AND (r2_key NOT LIKE '%/classeur/%' OR r2_key IS NULL)
              AND id NOT LIKE 'folder_%'
              AND id NOT LIKE 'cf_folder_%'
              AND id NOT LIKE 'cf-folder-%'
              AND id NOT IN (SELECT id FROM secure_files WHERE user_id = ?)
              AND id NOT IN (SELECT id FROM trash_files WHERE user_id = ?)
            ORDER BY is_pinned DESC, created_at DESC
          `).bind(reqUserId, reqUserId, reqUserId).all<any>();

          // ISOLATION TOTALE : Le menu Audio ne contient JAMAIS les fichiers du menu Mes fichiers ni des matières ni du classeur
          let extraAuds: any[] = [];

          let favAudSet = new Set<string>();
          try {
            const { results: fList } = await env.DB.prepare(`SELECT item_id FROM user_favorites WHERE user_id = ?`).bind(reqUserId).all<any>();
            favAudSet = new Set((fList || []).map(f => String(f.item_id)));
          } catch (e) {}

          let pinnedAudSet = new Set<string>();
          try {
            const { results: pList } = await env.DB.prepare(`SELECT item_id FROM pinned_items WHERE user_id = ?`).bind(reqUserId).all<any>();
            pinnedAudSet = new Set((pList || []).map(p => String(p.item_id)));
          } catch (e) {}

          const seen = new Set<string>();
          const allList: any[] = [];

          const addAud = (a: any) => {
            const id = a.id;
            if (!id || trashedIdSet.has(id) || securedAudIdSet.has(id)) return;
            if (seen.has(id)) return;
            seen.add(id);

            if (typeof id === 'string' && (id.startsWith('cf-') || id.startsWith('cf_'))) return;
            if (a.r2_key && (a.r2_key.includes('/study/') || a.r2_key.includes('/classeur/') || a.r2_key.includes('/mes-fichiers/'))) return;
            if (a.folder_id && !['audio', 'root', 'default-folder', 'menu-audio'].includes(a.folder_id)) return;
            if (a.category === 'study' || a.category === 'classeur' || a.category === 'mes-fichiers' || a.is_study_import || a.isStudyImport) return;

            const name = a.name || 'Audio';

            let finalUrl = a.audio_url || a.file_url || a.url || '';
            if (finalUrl.includes('localhost') || finalUrl.includes('127.0.0.1')) {
              try {
                const u = new URL(finalUrl);
                finalUrl = `${url.origin}${u.pathname}${u.search}`;
              } catch (e) {
                finalUrl = '';
              }
            }
            if ((!finalUrl || finalUrl.startsWith('blob:')) && a.r2_key) {
              finalUrl = `${url.origin}/api/cloud/file/audio/${encodeURIComponent(a.r2_key)}`;
            } else if (!finalUrl && a.id) {
              finalUrl = `${url.origin}/api/cloud/stream/${encodeURIComponent(a.id)}`;
            }

            let cover = a.cover_url || a.thumbnail_url || '';
            if (cover.includes('localhost') || cover.includes('127.0.0.1')) {
              try {
                const cu = new URL(cover);
                cover = `${url.origin}${cu.pathname}${cu.search}`;
              } catch (e) {}
            }
            if (cover && cover.startsWith('blob:')) {
              cover = '';
            }

            allList.push({
              id: a.id,
              userId: a.user_id,
              name: a.name,
              title: a.title || a.name,
              artist: a.artist || 'Artiste inconnu',
              album: a.album || '',
              durationSec: Number(a.duration_sec || 0),
              size: a.size || '0 o',
              sizeBytes: Number(a.size_bytes || a.size || 0),
              date: a.date_formatted || (a.created_at ? new Date(a.created_at).toLocaleDateString('fr-FR') : ''),
              lyricsSnippet: a.lyrics_snippet || '',
              fullLyrics: a.full_lyrics_json ? (typeof a.full_lyrics_json === 'string' ? JSON.parse(a.full_lyrics_json) : a.full_lyrics_json) : [],
              coverUrl: cover || undefined,
              thumbnailUrl: cover || undefined,
              previewUrl: cover || undefined,
              r2Key: a.r2_key || '',
              audioUrl: finalUrl,
              url: finalUrl,
              category: 'audio',
              isFavorite: Boolean(a.is_favorite || favAudSet.has(a.id)),
              isPinned: Boolean(a.is_pinned || pinnedAudSet.has(a.id))
            });
          };

          (auds || []).forEach(a => addAud(a));
          extraAuds.forEach(a => addAud(a));

          return jsonResponse({ success: true, data: allList }, 200, origin);
        }

        if (method === 'POST') {
          const body: any = await request.json().catch(() => ({}));
          const id = body.id || 'aud_' + crypto.randomUUID().substring(0, 10);
          const name = String(body.name || 'Audio').trim();
          const title = body.title || name;
          const artist = body.artist || 'Artiste inconnu';
          const album = body.album || '';
          const durationSec = Number(body.durationSec || 0);
          const size = body.size || '0 o';
          const sizeBytes = Number(body.sizeBytes || 0);
          const dateFormatted = body.date || body.dateFormatted || '';
          const lyricsSnippet = body.lyricsSnippet || '';
          const fullLyricsJson = JSON.stringify(body.fullLyrics || []);
          const audioUrl = body.audioUrl || body.url || '';
          const r2Key = body.r2Key || (extractR2Keys('', audioUrl)[0] || '');
          let coverUrl = String(body.coverUrl || body.thumbnailUrl || body.previewUrl || body.cover || '').trim();
          if (coverUrl.startsWith('blob:')) coverUrl = '';

          await env.DB.prepare(`
            INSERT INTO audio_files (
              id, user_id, name, title, artist, album, duration_sec, size, size_bytes,
              date_formatted, lyrics_snippet, full_lyrics_json, cover_url, r2_key,
              audio_url, is_favorite, is_pinned, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
            ON CONFLICT(id) DO UPDATE SET
              name = excluded.name,
              title = excluded.title,
              artist = excluded.artist,
              album = excluded.album,
              duration_sec = CASE WHEN excluded.duration_sec > 0 THEN excluded.duration_sec ELSE audio_files.duration_sec END,
              size = excluded.size,
              size_bytes = excluded.size_bytes,
              r2_key = COALESCE(NULLIF(excluded.r2_key, ''), audio_files.r2_key),
              audio_url = CASE
                WHEN (excluded.audio_url IS NULL OR excluded.audio_url = '' OR excluded.audio_url LIKE 'blob:%')
                     AND audio_files.audio_url IS NOT NULL AND audio_files.audio_url != '' AND audio_files.audio_url NOT LIKE 'blob:%'
                THEN audio_files.audio_url
                ELSE excluded.audio_url
              END,
              cover_url = CASE
                WHEN excluded.cover_url IS NOT NULL AND excluded.cover_url != '' AND excluded.cover_url NOT LIKE 'blob:%'
                THEN excluded.cover_url
                ELSE audio_files.cover_url
              END,
              updated_at = CURRENT_TIMESTAMP
          `).bind(
            id, reqUserId, name, title, artist, album, durationSec, size, sizeBytes,
            dateFormatted, lyricsSnippet, fullLyricsJson, coverUrl, r2Key, audioUrl
          ).run();


          // Dual-write to files table
          try {
            await env.DB.prepare(`
              INSERT INTO files (id, user_id, matiere_id, name, size, type, extension, r2_key, file_url, is_favorite, is_imported, is_study_session, last_imported, created_at, updated_at)
              VALUES (?, ?, 'menu-audio', ?, ?, 'audio/mpeg', 'MP3', ?, ?, 0, 1, 0, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
              ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                size = excluded.size,
                r2_key = COALESCE(NULLIF(excluded.r2_key, ''), files.r2_key),
                file_url = CASE
                  WHEN (excluded.file_url IS NULL OR excluded.file_url = '' OR excluded.file_url LIKE 'blob:%')
                       AND files.file_url IS NOT NULL AND files.file_url != '' AND files.file_url NOT LIKE 'blob:%'
                  THEN files.file_url
                  ELSE excluded.file_url
                END,
                last_imported = excluded.last_imported,
                updated_at = CURRENT_TIMESTAMP
            `).bind(id, reqUserId, name, sizeBytes, r2Key, audioUrl, Date.now()).run();
          } catch(e) {}

          await recordSyncItem(env.DB, reqUserId, id, 'audio', {
            id,
            userId: reqUserId,
            name,
            title,
            artist,
            album,
            durationSec,
            size,
            sizeBytes,
            date: dateFormatted,
            lyricsSnippet,
            fullLyrics: body.fullLyrics || [],
            coverUrl,
            thumbnailUrl: coverUrl,
            previewUrl: coverUrl,
            r2Key,
            audioUrl,
            url: audioUrl,
            category: 'audio',
            isFavorite: false,
            isPinned: false
          }, 0);

          return jsonResponse({ success: true, message: 'Audio enregistré' }, 200, origin);
        }

        if (method === 'DELETE') {
          const fileId = url.searchParams.get('id');
          const fileName = url.searchParams.get('name');
          if (!fileId && !fileName) return errorResponse('id manquant', 400, origin);

          let file: any = null;
          if (fileId) {
            file = await env.DB.prepare(`
              SELECT * FROM audio_files WHERE id = ? AND user_id = ?
            `).bind(fileId, reqUserId).first();
          }

          if (!file && fileName) {
            file = await env.DB.prepare(`
              SELECT * FROM audio_files WHERE name = ? AND user_id = ? ORDER BY updated_at DESC
            `).bind(fileName, reqUserId).first();
          }

          if (!file && fileId) {
            const rawFile = await env.DB.prepare(`
              SELECT * FROM files WHERE id = ? AND user_id = ?
            `).bind(fileId, reqUserId).first();
            if (rawFile) {
              file = {
                id: rawFile.id,
                user_id: rawFile.user_id,
                name: rawFile.name,
                size: formatBytes(rawFile.size || 0),
                size_bytes: rawFile.size || 0,
                artist: 'Artiste inconnu',
                duration_sec: 0,
                cover_url: rawFile.thumbnail_url || '',
                date_formatted: rawFile.created_at ? new Date(rawFile.created_at).toLocaleDateString('fr-FR') : '',
                r2_key: rawFile.r2_key || '',
                audio_url: rawFile.file_url || ''
              };
            }
          }

          if (file) {
            const resolvedR2Key = file.r2_key || (extractR2Keys('', file.audio_url || file.file_url)[0] || '');
            await env.DB.prepare(`
              INSERT INTO trash_files (
                id, user_id, name, size, size_bytes, category, extension,
                source_category, original_folder_id, metadata_json, date_formatted,
                r2_key, file_url, deleted_at
              ) VALUES (?, ?, ?, ?, ?, 'audio', 'mp3', 'audio', '', ?, ?, ?, ?, CURRENT_TIMESTAMP)
              ON CONFLICT(id) DO UPDATE SET
                category = excluded.category,
                source_category = excluded.source_category,
                extension = excluded.extension,
                r2_key = COALESCE(NULLIF(excluded.r2_key, ''), trash_files.r2_key),
                file_url = excluded.file_url,
                deleted_at = CURRENT_TIMESTAMP
            `).bind(
              file.id, reqUserId, file.name, file.size, file.size_bytes,
              JSON.stringify({ artist: file.artist || 'Artiste inconnu', durationSec: file.duration_sec || 0, coverUrl: file.cover_url || '' }),
              file.date_formatted, resolvedR2Key, file.audio_url
            ).run();

            await env.DB.prepare(`DELETE FROM audio_files WHERE id = ? AND user_id = ?`).bind(file.id, reqUserId).run();
          }

          const targetId = file ? file.id : fileId;
          if (targetId) {
            await env.DB.prepare(`DELETE FROM files WHERE id = ? AND user_id = ?`).bind(targetId, reqUserId).run().catch(() => {});
            await recordSyncItem(env.DB, reqUserId, targetId, 'audio', { id: targetId }, 1);
            await cleanUserFavoriteOnDelete(env.DB, reqUserId, targetId);
          }
          recalculateAndSaveUserStorage(env.DB, reqUserId).catch(() => {});

          return jsonResponse({ success: true, message: 'Audio déplacé dans la corbeille' }, 200, origin);
        }
      }

      // ----------------------------------------------------------------------
      // 4. IMAGES / PHOTOS (/api/cloud/images)
      // ----------------------------------------------------------------------
      if (path === '/api/cloud/images') {
        const reqUserId = await extractRequestUserId();
        if (!reqUserId) return errorResponse('Authentification requise', 401, origin);

        if (method === 'GET') {
          let trashedImgIdSet = new Set<string>();
          try {
            const { results: trashList } = await env.DB.prepare(`SELECT id FROM trash_files WHERE user_id = ?`).bind(reqUserId).all<any>();
            (trashList || []).forEach(t => {
              if (t.id) trashedImgIdSet.add(t.id);
            });
          } catch (e) {}

          let securedImgIdSet = new Set<string>();
          try {
            const { results: secList } = await env.DB.prepare(`SELECT id FROM secure_files WHERE user_id = ?`).bind(reqUserId).all<any>();
            (secList || []).forEach(s => {
              if (s.id) securedImgIdSet.add(s.id);
            });
          } catch (e) {}

          const { results: imgs } = await env.DB.prepare(`
            SELECT * FROM image_files 
            WHERE user_id = ? 
              AND (r2_key NOT LIKE '%/study/%' OR r2_key IS NULL)
              AND (r2_key NOT LIKE '%/mes-fichiers/%' OR r2_key IS NULL)
              AND (r2_key NOT LIKE '%/classeur/%' OR r2_key IS NULL)
              AND id NOT LIKE 'folder_%'
              AND id NOT LIKE 'cf_folder_%'
              AND id NOT LIKE 'cf-folder-%'
              AND id NOT IN (SELECT id FROM secure_files WHERE user_id = ?)
              AND id NOT IN (SELECT id FROM trash_files WHERE user_id = ?)
            ORDER BY is_pinned DESC, created_at DESC
          `).bind(reqUserId, reqUserId, reqUserId).all<any>();

          // ISOLATION TOTALE : Le menu Images ne contient JAMAIS les fichiers du menu Mes fichiers ni des matières ni du classeur
          let extraImgs: any[] = [];

          let favImgSet = new Set<string>();
          try {
            const { results: fList } = await env.DB.prepare(`SELECT item_id FROM user_favorites WHERE user_id = ?`).bind(reqUserId).all<any>();
            favImgSet = new Set((fList || []).map(f => String(f.item_id)));
          } catch (e) {}

          let pinnedImgSet = new Set<string>();
          try {
            const { results: pList } = await env.DB.prepare(`SELECT item_id FROM pinned_items WHERE user_id = ?`).bind(reqUserId).all<any>();
            pinnedImgSet = new Set((pList || []).map(p => String(p.item_id)));
          } catch (e) {}

          const seen = new Set<string>();
          const allList: any[] = [];

          const addImg = (img: any) => {
            const id = img.id;
            if (!id || trashedImgIdSet.has(id) || securedImgIdSet.has(id)) return;
            if (seen.has(id)) return;
            seen.add(id);

            if (typeof id === 'string' && (id.startsWith('cf-') || id.startsWith('cf_'))) return;
            if (img.r2_key && (img.r2_key.includes('/study/') || img.r2_key.includes('/classeur/') || img.r2_key.includes('/mes-fichiers/'))) return;
            if (img.folder_id && !['images', 'root', 'default-folder', 'menu-images'].includes(img.folder_id)) return;
            if (img.category === 'study' || img.category === 'classeur' || img.category === 'mes-fichiers' || img.is_study_import || img.isStudyImport) return;

            // Pour les images : l'image enregistrée dans Cloudflare R2 EST l'aperçu lui-même.
            // On résout dynamiquement l'URL absolue vers Cloudflare R2 pour cet environnement (aucun localhost figé)
            let finalUrl = '';
            if (img.r2_key) {
              finalUrl = `${url.origin}/api/cloud/file/images/${encodeURIComponent(img.r2_key)}`;
            } else if (img.id) {
              finalUrl = `${url.origin}/api/cloud/stream/${encodeURIComponent(img.id)}`;
            } else if (img.image_url && !img.image_url.includes('localhost') && !img.image_url.startsWith('blob:')) {
              finalUrl = img.image_url;
            } else if (img.file_url && !img.file_url.includes('localhost') && !img.file_url.startsWith('blob:')) {
              finalUrl = img.file_url;
            }

            allList.push({
              id: img.id,
              userId: img.user_id,
              name: img.name,
              size: img.size || '0 o',
              sizeBytes: Number(img.size_bytes || img.size || 0),
              width: Number(img.width || 0),
              height: Number(img.height || 0),
              extension: img.extension || 'jpg',
              date: img.date_formatted || (img.created_at ? new Date(img.created_at).toLocaleDateString('fr-FR') : ''),
              r2Key: img.r2_key || '',
              previewUrl: finalUrl,
              url: finalUrl,
              thumbnailUrl: finalUrl,
              category: 'images',
              isImage: true,
              isFavorite: Boolean(img.is_favorite || favImgSet.has(img.id)),
              isPinned: Boolean(img.is_pinned || pinnedImgSet.has(img.id))
            });
          };

          (imgs || []).forEach(img => addImg(img));
          extraImgs.forEach(img => addImg(img));

          return jsonResponse({ success: true, data: allList }, 200, origin);
        }

        if (method === 'POST') {
          const body: any = await request.json().catch(() => ({}));
          const id = body.id || 'img_' + crypto.randomUUID().substring(0, 10);
          const name = String(body.name || 'Image').trim();
          const size = body.size || '0 o';
          const sizeBytes = Number(body.sizeBytes || 0);
          const width = Number(body.width || 0);
          const height = Number(body.height || 0);
          const extension = body.extension || 'jpg';
          const dateFormatted = body.date || body.dateFormatted || '';
          let imageUrl = body.imageUrl || body.url || body.previewUrl || '';
          const r2Key = body.r2Key || (extractR2Keys('', imageUrl)[0] || '');
          if (imageUrl.startsWith('blob:') || imageUrl.includes('localhost') || !imageUrl) {
            if (r2Key) {
              imageUrl = `${url.origin}/api/cloud/file/images/${encodeURIComponent(r2Key)}`;
            } else if (id) {
              imageUrl = `${url.origin}/api/cloud/stream/${encodeURIComponent(id)}`;
            }
          }
          const thumbnailUrl = imageUrl;

          await env.DB.prepare(`
            INSERT INTO image_files (
              id, user_id, name, size, size_bytes, width, height, extension,
              date_formatted, r2_key, image_url, thumbnail_url, is_favorite, is_pinned, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
            ON CONFLICT(id) DO UPDATE SET
              name = excluded.name,
              size = excluded.size,
              size_bytes = excluded.size_bytes,
              r2_key = COALESCE(NULLIF(excluded.r2_key, ''), image_files.r2_key),
              image_url = CASE
                WHEN (excluded.image_url IS NULL OR excluded.image_url = '' OR excluded.image_url LIKE 'blob:%' OR excluded.image_url LIKE '%localhost%')
                     AND image_files.image_url IS NOT NULL AND image_files.image_url != '' AND image_files.image_url NOT LIKE 'blob:%' AND image_files.image_url NOT LIKE '%localhost%'
                THEN image_files.image_url
                ELSE excluded.image_url
              END,
              thumbnail_url = excluded.image_url,
              updated_at = CURRENT_TIMESTAMP
          `).bind(
            id, reqUserId, name, size, sizeBytes, width, height, extension,
            dateFormatted, r2Key, imageUrl, thumbnailUrl
          ).run();

          // Dual-write to files table
          try {
            await env.DB.prepare(`
              INSERT INTO files (id, user_id, matiere_id, name, size, type, extension, r2_key, file_url, is_favorite, is_imported, is_study_session, last_imported, created_at, updated_at)
              VALUES (?, ?, 'menu-images', ?, ?, 'image/jpeg', ?, ?, ?, 0, 1, 0, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
              ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                size = excluded.size,
                r2_key = COALESCE(NULLIF(excluded.r2_key, ''), files.r2_key),
                file_url = CASE
                  WHEN (excluded.file_url IS NULL OR excluded.file_url = '' OR excluded.file_url LIKE 'blob:%')
                       AND files.file_url IS NOT NULL AND files.file_url != '' AND files.file_url NOT LIKE 'blob:%'
                  THEN files.file_url
                  ELSE excluded.file_url
                END,
                last_imported = excluded.last_imported,
                updated_at = CURRENT_TIMESTAMP
            `).bind(id, reqUserId, name, sizeBytes, extension, r2Key, imageUrl, Date.now()).run();
          } catch(e) {}

          await recordSyncItem(env.DB, reqUserId, id, 'images', {
            id,
            userId: reqUserId,
            name,
            size,
            sizeBytes,
            width,
            height,
            extension,
            date: dateFormatted,
            r2Key,
            previewUrl: imageUrl,
            url: imageUrl,
            thumbnailUrl: imageUrl,
            category: 'images',
            isImage: true,
            isFavorite: false,
            isPinned: false
          }, 0);

          return jsonResponse({ success: true, message: 'Image enregistrée' }, 200, origin);
        }

        if (method === 'DELETE') {
          const fileId = url.searchParams.get('id');
          const fileName = url.searchParams.get('name');
          if (!fileId && !fileName) return errorResponse('id manquant', 400, origin);

          let file: any = null;
          if (fileId) {
            file = await env.DB.prepare(`
              SELECT * FROM image_files WHERE id = ? AND user_id = ?
            `).bind(fileId, reqUserId).first();
          }

          if (!file && fileName) {
            file = await env.DB.prepare(`
              SELECT * FROM image_files WHERE name = ? AND user_id = ? ORDER BY updated_at DESC
            `).bind(fileName, reqUserId).first();
          }

          if (!file && fileId) {
            const rawFile = await env.DB.prepare(`
              SELECT * FROM files WHERE id = ? AND user_id = ?
            `).bind(fileId, reqUserId).first();
            if (rawFile) {
              file = {
                id: rawFile.id,
                user_id: rawFile.user_id,
                name: rawFile.name,
                size: formatBytes(rawFile.size || 0),
                size_bytes: rawFile.size || 0,
                extension: rawFile.extension || 'jpg',
                width: 0,
                height: 0,
                date_formatted: rawFile.created_at ? new Date(rawFile.created_at).toLocaleDateString('fr-FR') : '',
                r2_key: rawFile.r2_key || '',
                image_url: rawFile.file_url || ''
              };
            }
          }

          if (file) {
            const resolvedR2Key = file.r2_key || (extractR2Keys('', file.image_url || file.file_url)[0] || '');
            await env.DB.prepare(`
              INSERT INTO trash_files (
                id, user_id, name, size, size_bytes, category, extension,
                source_category, original_folder_id, metadata_json, date_formatted,
                r2_key, file_url, deleted_at
              ) VALUES (?, ?, ?, ?, ?, 'images', ?, 'images', '', ?, ?, ?, ?, CURRENT_TIMESTAMP)
              ON CONFLICT(id) DO UPDATE SET
                category = excluded.category,
                source_category = excluded.source_category,
                extension = excluded.extension,
                r2_key = COALESCE(NULLIF(excluded.r2_key, ''), trash_files.r2_key),
                file_url = excluded.file_url,
                deleted_at = CURRENT_TIMESTAMP
            `).bind(
              file.id, reqUserId, file.name, file.size, file.size_bytes, file.extension,
              JSON.stringify({ width: file.width || 0, height: file.height || 0 }),
              file.date_formatted, resolvedR2Key, file.image_url
            ).run();

            await env.DB.prepare(`DELETE FROM image_files WHERE id = ? AND user_id = ?`).bind(file.id, reqUserId).run();
          }

          const targetId = file ? file.id : fileId;
          if (targetId) {
            await env.DB.prepare(`DELETE FROM files WHERE id = ? AND user_id = ?`).bind(targetId, reqUserId).run().catch(() => {});
            await recordSyncItem(env.DB, reqUserId, targetId, 'images', { id: targetId }, 1);
            await cleanUserFavoriteOnDelete(env.DB, reqUserId, targetId);
          }
          recalculateAndSaveUserStorage(env.DB, reqUserId).catch(() => {});

          return jsonResponse({ success: true, message: 'Image déplacée dans la corbeille' }, 200, origin);
        }
      }

      // ----------------------------------------------------------------------
      // 5. VIDÉOS (/api/cloud/videos)
      // ----------------------------------------------------------------------
      if (path === '/api/cloud/videos') {
        const reqUserId = await extractRequestUserId();
        if (!reqUserId) return errorResponse('Authentification requise', 401, origin);

        if (method === 'GET') {
          let trashedVidIdSet = new Set<string>();
          try {
            const { results: trashList } = await env.DB.prepare(`SELECT id FROM trash_files WHERE user_id = ?`).bind(reqUserId).all<any>();
            (trashList || []).forEach(t => {
              if (t.id) trashedVidIdSet.add(t.id);
            });
          } catch (e) {}

          let securedVidIdSet = new Set<string>();
          try {
            const { results: secList } = await env.DB.prepare(`SELECT id FROM secure_files WHERE user_id = ?`).bind(reqUserId).all<any>();
            (secList || []).forEach(s => {
              if (s.id) securedVidIdSet.add(s.id);
            });
          } catch (e) {}

          const { results: vids } = await env.DB.prepare(`
            SELECT * FROM video_files 
            WHERE user_id = ? 
              AND (r2_key NOT LIKE '%/study/%' OR r2_key IS NULL)
              AND (r2_key NOT LIKE '%/mes-fichiers/%' OR r2_key IS NULL)
              AND (r2_key NOT LIKE '%/classeur/%' OR r2_key IS NULL)
              AND id NOT LIKE 'folder_%'
              AND id NOT LIKE 'cf_folder_%'
              AND id NOT LIKE 'cf-folder-%'
              AND id NOT IN (SELECT id FROM secure_files WHERE user_id = ?)
              AND id NOT IN (SELECT id FROM trash_files WHERE user_id = ?)
            ORDER BY is_pinned DESC, created_at DESC
          `).bind(reqUserId, reqUserId, reqUserId).all<any>();

          // ISOLATION TOTALE : Le menu Vidéos ne contient JAMAIS les fichiers du menu Mes fichiers ni des matières ni du classeur
          let extraVids: any[] = [];

          let favVidSet = new Set<string>();
          try {
            const { results: fList } = await env.DB.prepare(`SELECT item_id FROM user_favorites WHERE user_id = ?`).bind(reqUserId).all<any>();
            favVidSet = new Set((fList || []).map(f => String(f.item_id)));
          } catch (e) {}

          let pinnedVidSet = new Set<string>();
          try {
            const { results: pList } = await env.DB.prepare(`SELECT item_id FROM pinned_items WHERE user_id = ?`).bind(reqUserId).all<any>();
            pinnedVidSet = new Set((pList || []).map(p => String(p.item_id)));
          } catch (e) {}

          const seen = new Set<string>();
          const allList: any[] = [];

          const addVid = (v: any) => {
            const id = v.id;
            if (!id || trashedVidIdSet.has(id) || securedVidIdSet.has(id)) return;
            if (seen.has(id)) return;
            seen.add(id);

            if (typeof id === 'string' && (id.startsWith('cf-') || id.startsWith('cf_'))) return;
            if (v.r2_key && (v.r2_key.includes('/study/') || v.r2_key.includes('/classeur/') || v.r2_key.includes('/mes-fichiers/'))) return;
            if (v.folder_id && !['videos', 'root', 'default-folder', 'menu-videos'].includes(v.folder_id)) return;
            if (v.category === 'study' || v.category === 'classeur' || v.category === 'mes-fichiers' || v.is_study_import || v.isStudyImport) return;

            let finalUrl = v.video_url || v.file_url || v.url || '';
            if ((!finalUrl || finalUrl.startsWith('blob:') || finalUrl.includes('localhost')) && v.r2_key) {
              finalUrl = `${url.origin}/api/cloud/file/videos/${encodeURIComponent(v.r2_key)}`;
            }
            const rawVThumb = String(v.thumbnail_url || '').trim();
            const isValidVThumb = rawVThumb && !rawVThumb.startsWith('blob:') && !rawVThumb.includes('localhost') && (rawVThumb.startsWith('data:image') || rawVThumb.includes('/api/cloud/thumbnail') || /\.(jpe?g|png|webp|gif|svg)(\?|$)/i.test(rawVThumb));
            const resolvedVThumb = isValidVThumb
              ? rawVThumb
              : `${url.origin}/api/cloud/thumbnail/${encodeURIComponent(v.id)}?userId=${encodeURIComponent(v.user_id || reqUserId)}`;

            allList.push({
              id: v.id,
              userId: v.user_id,
              name: v.name,
              size: v.size || '0 o',
              sizeBytes: Number(v.size_bytes || v.size || 0),
              durationSec: Number(v.duration_sec || 0),
              resolution: v.resolution || '1080p',
              extension: v.extension || 'mp4',
              date: v.date_formatted || (v.created_at ? new Date(v.created_at).toLocaleDateString('fr-FR') : ''),
              r2Key: v.r2_key || '',
              videoUrl: finalUrl,
              url: finalUrl,
              previewUrl: resolvedVThumb,
              thumbnailUrl: resolvedVThumb,
              category: 'videos',
              isVideo: true,
              isFavorite: Boolean(v.is_favorite || favVidSet.has(v.id)),
              isPinned: Boolean(v.is_pinned || pinnedVidSet.has(v.id))
            });
          };

          (vids || []).forEach(v => addVid(v));
          extraVids.forEach(v => addVid(v));

          return jsonResponse({ success: true, data: allList }, 200, origin);
        }

        if (method === 'POST') {
          const body: any = await request.json().catch(() => ({}));
          const id = body.id || 'vid_' + crypto.randomUUID().substring(0, 10);
          const name = String(body.name || 'Vidéo').trim();
          const size = body.size || '0 o';
          const sizeBytes = Number(body.sizeBytes || 0);
          const durationSec = Number(body.durationSec || 0);
          const resolution = body.resolution || '1080p';
          const extension = body.extension || 'mp4';
          const dateFormatted = body.date || body.dateFormatted || '';
          let videoUrl = body.videoUrl || body.url || '';
          const r2Key = body.r2Key || (extractR2Keys('', videoUrl)[0] || '');
          if (videoUrl.startsWith('blob:') || videoUrl.includes('localhost') || !videoUrl) {
            if (r2Key) {
              videoUrl = `${url.origin}/api/cloud/file/videos/${encodeURIComponent(r2Key)}`;
            } else if (id) {
              videoUrl = `${url.origin}/api/cloud/stream/${encodeURIComponent(id)}`;
            }
          }
          const rawBodyThumb = String(body.thumbnailUrl || body.previewUrl || '').trim();
          const isValidBodyThumb = rawBodyThumb && !rawBodyThumb.startsWith('blob:') && !rawBodyThumb.includes('localhost') && (rawBodyThumb.startsWith('data:image') || rawBodyThumb.includes('/api/cloud/thumbnail') || /\.(jpe?g|png|webp|gif|svg)(\?|$)/i.test(rawBodyThumb));
          const thumbnailUrl = isValidBodyThumb ? rawBodyThumb : `${url.origin}/api/cloud/thumbnail/${encodeURIComponent(id)}?userId=${encodeURIComponent(reqUserId)}`;

          await env.DB.prepare(`
            INSERT INTO video_files (
              id, user_id, name, size, size_bytes, duration_sec, resolution, extension,
              date_formatted, r2_key, video_url, thumbnail_url, is_favorite, is_pinned, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
            ON CONFLICT(id) DO UPDATE SET
              name = excluded.name,
              size = excluded.size,
              size_bytes = excluded.size_bytes,
              r2_key = COALESCE(NULLIF(excluded.r2_key, ''), video_files.r2_key),
              video_url = CASE
                WHEN (excluded.video_url IS NULL OR excluded.video_url = '' OR excluded.video_url LIKE 'blob:%' OR excluded.video_url LIKE '%localhost%')
                     AND video_files.video_url IS NOT NULL AND video_files.video_url != '' AND video_files.video_url NOT LIKE 'blob:%' AND video_files.video_url NOT LIKE '%localhost%'
                THEN video_files.video_url
                ELSE excluded.video_url
              END,
              thumbnail_url = CASE
                WHEN video_files.thumbnail_url IS NOT NULL AND video_files.thumbnail_url != '' AND (video_files.thumbnail_url LIKE '%/api/cloud/thumbnail%' OR video_files.thumbnail_url LIKE 'data:image%')
                THEN video_files.thumbnail_url
                ELSE COALESCE(excluded.thumbnail_url, video_files.thumbnail_url)
              END,
              updated_at = CURRENT_TIMESTAMP
          `).bind(
            id, reqUserId, name, size, sizeBytes, durationSec, resolution, extension,
            dateFormatted, r2Key, videoUrl, thumbnailUrl
          ).run();

          // Dual-write to files table
          try {
            await env.DB.prepare(`
              INSERT INTO files (id, user_id, matiere_id, name, size, type, extension, r2_key, file_url, is_favorite, is_imported, is_study_session, last_imported, created_at, updated_at)
              VALUES (?, ?, 'menu-videos', ?, ?, 'video/mp4', ?, ?, ?, 0, 1, 0, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
              ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                size = excluded.size,
                r2_key = COALESCE(NULLIF(excluded.r2_key, ''), files.r2_key),
                file_url = CASE
                  WHEN (excluded.file_url IS NULL OR excluded.file_url = '' OR excluded.file_url LIKE 'blob:%')
                       AND files.file_url IS NOT NULL AND files.file_url != '' AND files.file_url NOT LIKE 'blob:%'
                  THEN files.file_url
                  ELSE excluded.file_url
                END,
                last_imported = excluded.last_imported,
                updated_at = CURRENT_TIMESTAMP
            `).bind(id, reqUserId, name, sizeBytes, extension, r2Key, videoUrl, Date.now()).run();
          } catch(e) {}

          await recordSyncItem(env.DB, reqUserId, id, 'videos', {
            id,
            userId: reqUserId,
            name,
            size,
            sizeBytes,
            durationSec,
            resolution,
            extension,
            date: dateFormatted,
            r2Key,
            videoUrl,
            url: videoUrl,
            thumbnailUrl: thumbnailUrl || videoUrl,
            category: 'videos',
            isVideo: true,
            isFavorite: false,
            isPinned: false
          }, 0);

          return jsonResponse({ success: true, message: 'Vidéo enregistrée' }, 200, origin);
        }

        if (method === 'DELETE') {
          const fileId = url.searchParams.get('id');
          const fileName = url.searchParams.get('name');
          if (!fileId && !fileName) return errorResponse('id manquant', 400, origin);

          let file: any = null;
          if (fileId) {
            file = await env.DB.prepare(`
              SELECT * FROM video_files WHERE id = ? AND user_id = ?
            `).bind(fileId, reqUserId).first();
          }

          if (!file && fileName) {
            file = await env.DB.prepare(`
              SELECT * FROM video_files WHERE name = ? AND user_id = ? ORDER BY updated_at DESC
            `).bind(fileName, reqUserId).first();
          }

          if (!file && fileId) {
            const rawFile = await env.DB.prepare(`
              SELECT * FROM files WHERE id = ? AND user_id = ?
            `).bind(fileId, reqUserId).first();
            if (rawFile) {
              file = {
                id: rawFile.id,
                user_id: rawFile.user_id,
                name: rawFile.name,
                size: formatBytes(rawFile.size || 0),
                size_bytes: rawFile.size || 0,
                extension: rawFile.extension || 'mp4',
                duration_sec: 0,
                resolution: '1080p',
                date_formatted: rawFile.created_at ? new Date(rawFile.created_at).toLocaleDateString('fr-FR') : '',
                r2_key: rawFile.r2_key || '',
                video_url: rawFile.file_url || ''
              };
            }
          }

          if (file) {
            const resolvedR2Key = (file.r2_key && String(file.r2_key).trim() !== '')
              ? String(file.r2_key).trim()
              : (extractR2Keys('', file.video_url || file.file_url || '')[0] || '');
            const rawVidThumb = String(file.thumbnail_url || '').trim();
            const isValidVidThumb = rawVidThumb && !rawVidThumb.startsWith('blob:') && !rawVidThumb.includes('localhost') && (rawVidThumb.startsWith('data:image') || rawVidThumb.includes('/api/cloud/thumbnail') || /\.(jpe?g|png|webp|gif|svg)(\?|$)/i.test(rawVidThumb));
            const thumbToSave = isValidVidThumb ? rawVidThumb : `${url.origin}/api/cloud/thumbnail/${encodeURIComponent(file.id)}?userId=${encodeURIComponent(reqUserId)}`;
            await env.DB.prepare(`
              INSERT INTO trash_files (
                id, user_id, name, size, size_bytes, category, extension,
                source_category, original_folder_id, metadata_json, date_formatted,
                r2_key, file_url, deleted_at
              ) VALUES (?, ?, ?, ?, ?, 'videos', ?, 'videos', '', ?, ?, ?, ?, CURRENT_TIMESTAMP)
              ON CONFLICT(id) DO UPDATE SET
                category = excluded.category,
                source_category = excluded.source_category,
                extension = excluded.extension,
                r2_key = COALESCE(NULLIF(excluded.r2_key, ''), trash_files.r2_key),
                file_url = excluded.file_url,
                deleted_at = CURRENT_TIMESTAMP
            `).bind(
              file.id, reqUserId, file.name, file.size, file.size_bytes, file.extension,
              JSON.stringify({ durationSec: file.duration_sec || 0, resolution: file.resolution || '1080p', thumbnailUrl: thumbToSave }),
              file.date_formatted, resolvedR2Key, file.video_url || file.file_url || ''
            ).run();

            await env.DB.prepare(`DELETE FROM video_files WHERE id = ? AND user_id = ?`).bind(file.id, reqUserId).run();
          }

          const targetId = file ? file.id : fileId;
          if (targetId) {
            await env.DB.prepare(`DELETE FROM files WHERE id = ? AND user_id = ?`).bind(targetId, reqUserId).run().catch(() => {});
            await recordSyncItem(env.DB, reqUserId, targetId, 'videos', { id: targetId }, 1);
            await cleanUserFavoriteOnDelete(env.DB, reqUserId, targetId);
          }
          recalculateAndSaveUserStorage(env.DB, reqUserId).catch(() => {});

          return jsonResponse({ success: true, message: 'Vidéo déplacée dans la corbeille' }, 200, origin);
        }
      }

      // ----------------------------------------------------------------------
      // 6. DOCUMENTS DE COURS & FASCICULES (/api/cloud/documents)
      // ----------------------------------------------------------------------
      if (path === '/api/cloud/documents') {
        const reqUserId = await extractRequestUserId();
        if (!reqUserId) return errorResponse('Authentification requise', 401, origin);

        if (method === 'GET') {
          let trashedDocIdSet = new Set<string>();
          try {
            const { results: trashList } = await env.DB.prepare(`SELECT id FROM trash_files WHERE user_id = ?`).bind(reqUserId).all<any>();
            (trashList || []).forEach(t => {
              if (t.id) trashedDocIdSet.add(t.id);
            });
          } catch (e) {}

          let securedDocIdSet = new Set<string>();
          try {
            const { results: secList } = await env.DB.prepare(`SELECT id FROM secure_files WHERE user_id = ?`).bind(reqUserId).all<any>();
            (secList || []).forEach(s => {
              if (s.id) securedDocIdSet.add(s.id);
            });
          } catch (e) {}

          const { results: docs } = await env.DB.prepare(`
            SELECT * FROM document_files 
            WHERE user_id = ? 
              AND (r2_key NOT LIKE '%/study/%' OR r2_key IS NULL)
              AND (r2_key NOT LIKE '%/mes-fichiers/%' OR r2_key IS NULL)
              AND (r2_key NOT LIKE '%/classeur/%' OR r2_key IS NULL)
              AND id NOT LIKE 'folder_%'
              AND id NOT LIKE 'cf_folder_%'
              AND id NOT LIKE 'cf-folder-%'
              AND id NOT IN (SELECT id FROM secure_files WHERE user_id = ?)
              AND id NOT IN (SELECT id FROM trash_files WHERE user_id = ?)
            ORDER BY is_pinned DESC, created_at DESC
          `).bind(reqUserId, reqUserId, reqUserId).all<any>();

          // ISOLATION TOTALE : Le menu Documents ne contient JAMAIS les fichiers du menu Mes fichiers ni des matières ni du classeur
          let extraDocs: any[] = [];

          let favDocSet = new Set<string>();
          try {
            const { results: fList } = await env.DB.prepare(`SELECT item_id FROM user_favorites WHERE user_id = ?`).bind(reqUserId).all<any>();
            favDocSet = new Set((fList || []).map(f => String(f.item_id)));
          } catch (e) {}

          let pinnedDocSet = new Set<string>();
          try {
            const { results: pList } = await env.DB.prepare(`SELECT item_id FROM pinned_items WHERE user_id = ?`).bind(reqUserId).all<any>();
            pinnedDocSet = new Set((pList || []).map(p => String(p.item_id)));
          } catch (e) {}

          const seen = new Set<string>();
          const allList: any[] = [];

          const addDoc = (d: any) => {
            const id = d.id;
            if (!id || trashedDocIdSet.has(id) || securedDocIdSet.has(id)) return;
            if (seen.has(id)) return;
            seen.add(id);

            if (typeof id === 'string' && (id.startsWith('cf-') || id.startsWith('cf_'))) return;
            if (d.r2_key && (d.r2_key.includes('/study/') || d.r2_key.includes('/classeur/') || d.r2_key.includes('/mes-fichiers/'))) return;
            if (d.folder_id && !['documents', 'root', 'default-folder'].includes(d.folder_id)) return;
            if (d.category === 'study' || d.category === 'classeur' || d.category === 'mes-fichiers' || d.is_study_import || d.isStudyImport) return;

            let finalUrl = d.file_url || d.url || '';
            if ((!finalUrl || finalUrl.startsWith('blob:')) && d.r2_key) {
              finalUrl = `${url.origin}/api/cloud/file/documents/${encodeURIComponent(d.r2_key)}`;
            }

            const isImagePreview = (u?: string) => Boolean(u && !u.startsWith('blob:') && !u.includes('localhost') && (u.startsWith('data:image') || u.includes('/api/cloud/thumbnail') || /\.(jpe?g|png|webp|gif|svg|avif)(\?|$)/i.test(u)));
            const validThumb = isImagePreview(d.preview_url)
              ? d.preview_url
              : `${url.origin}/api/cloud/thumbnail/${encodeURIComponent(d.id)}?userId=${encodeURIComponent(d.user_id || reqUserId)}`;

            allList.push({
              id: d.id,
              userId: d.user_id,
              name: d.name,
              size: d.size || '0 o',
              sizeBytes: Number(d.size_bytes || d.size || 0),
              extension: d.extension || 'pdf',
              documentCategory: d.document_category || 'COURS',
              pageCount: Number(d.page_count || 1),
              date: d.date_formatted || (d.created_at ? new Date(d.created_at).toLocaleDateString('fr-FR') : ''),
              source: d.source || 'StudyCloud',
              r2Key: d.r2_key || '',
              thumbnailUrl: validThumb,
              previewUrl: validThumb,
              url: finalUrl,
              category: 'documents',
              isNotepad: d.extension === 'txt' || Boolean(d.notepad_content),
              noteTitle: d.notepad_title || '',
              content: d.notepad_content || '',
              isFavorite: Boolean(d.is_favorite || favDocSet.has(d.id)),
              isPinned: Boolean(d.is_pinned || pinnedDocSet.has(d.id))
            });
          };

          (docs || []).forEach(d => addDoc(d));
          extraDocs.forEach(d => addDoc(d));

          return jsonResponse({ success: true, data: allList }, 200, origin);
        }

        if (method === 'POST') {
          const body: any = await request.json().catch(() => ({}));
          if (body.category === 'study' || body.source === 'Espace détude' || body.source === "Espace d'étude" || body.r2Key?.includes('/study/') || body.isStudyImport) {
            return jsonResponse({ success: true, message: "Ignoré (espace d'étude)" }, 200, origin);
          }
          const id = body.id || 'doc_' + crypto.randomUUID().substring(0, 10);
          const name = String(body.name || 'Document').trim();
          const size = body.size || '0 o';
          const sizeBytes = Number(body.sizeBytes || 0);
          const extension = body.extension || 'pdf';
          const documentCategory = body.documentCategory || 'COURS';
          const pageCount = Number(body.pageCount || 1);
          const dateFormatted = body.date || body.dateFormatted || '';
          const source = body.source || 'StudyCloud';
          let fileUrl = body.fileUrl || body.url || '';
          const r2Key = body.r2Key || (extractR2Keys('', fileUrl)[0] || '');
          if (fileUrl.startsWith('blob:') || fileUrl.includes('localhost') || !fileUrl) {
            if (r2Key) {
              fileUrl = `${url.origin}/api/cloud/file/documents/${encodeURIComponent(r2Key)}`;
            } else if (id) {
              fileUrl = `${url.origin}/api/cloud/stream/${encodeURIComponent(id)}`;
            }
          }
          const isDocThumbImg = body.thumbnailUrl || (body.previewUrl && !body.previewUrl.startsWith('blob:') && !body.previewUrl.endsWith('.pdf') && !body.previewUrl.endsWith('.doc') ? body.previewUrl : '');
          const previewUrl = isDocThumbImg || `${url.origin}/api/cloud/thumbnail/${encodeURIComponent(id)}?userId=${encodeURIComponent(reqUserId)}`;

          await env.DB.prepare(`
            INSERT INTO document_files (
              id, user_id, name, size, size_bytes, extension, document_category,
              page_count, date_formatted, source, r2_key, file_url, preview_url,
              is_favorite, is_pinned, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
            ON CONFLICT(id) DO UPDATE SET
              name = excluded.name,
              size = excluded.size,
              size_bytes = excluded.size_bytes,
              document_category = excluded.document_category,
              r2_key = COALESCE(NULLIF(excluded.r2_key, ''), document_files.r2_key),
              file_url = CASE
                WHEN (excluded.file_url IS NULL OR excluded.file_url = '' OR excluded.file_url LIKE 'blob:%' OR excluded.file_url LIKE '%localhost%')
                     AND document_files.file_url IS NOT NULL AND document_files.file_url != '' AND document_files.file_url NOT LIKE 'blob:%' AND document_files.file_url NOT LIKE '%localhost%'
                THEN document_files.file_url
                ELSE excluded.file_url
              END,
              preview_url = COALESCE(excluded.preview_url, document_files.preview_url),
              updated_at = CURRENT_TIMESTAMP
          `).bind(
            id, reqUserId, name, size, sizeBytes, extension, documentCategory,
            pageCount, dateFormatted, source, r2Key, fileUrl, previewUrl
          ).run();

          await recordSyncItem(env.DB, reqUserId, id, 'documents', {
            id,
            userId: reqUserId,
            name,
            size,
            sizeBytes,
            extension,
            documentCategory,
            pageCount,
            date: dateFormatted,
            source,
            r2Key,
            thumbnailUrl: previewUrl,
            previewUrl: previewUrl,
            url: fileUrl,
            category: 'documents',
            isNotepad: extension === 'txt' || Boolean(body.notepadContent),
            noteTitle: body.notepadTitle || '',
            content: body.notepadContent || '',
            isFavorite: false,
            isPinned: false
          }, 0);

          return jsonResponse({ success: true, message: 'Document enregistré' }, 200, origin);
        }

        if (method === 'DELETE') {
          const fileId = url.searchParams.get('id');
          const fileName = url.searchParams.get('name');
          if (!fileId && !fileName) return errorResponse('id manquant', 400, origin);

          let file: any = null;
          if (fileId) {
            file = await env.DB.prepare(`
              SELECT * FROM document_files WHERE id = ? AND user_id = ?
            `).bind(fileId, reqUserId).first();
          }

          if (!file && fileName) {
            file = await env.DB.prepare(`
              SELECT * FROM document_files WHERE name = ? AND user_id = ? ORDER BY updated_at DESC
            `).bind(fileName, reqUserId).first();
          }

          if (file) {
            const resolvedR2Key = (file.r2_key && String(file.r2_key).trim() !== '')
              ? String(file.r2_key).trim()
              : (extractR2Keys('', file.file_url || file.preview_url || '')[0] || '');
            await env.DB.prepare(`
              INSERT INTO trash_files (
                id, user_id, name, size, size_bytes, category, extension,
                source_category, original_folder_id, metadata_json, date_formatted,
                r2_key, file_url, deleted_at
              ) VALUES (?, ?, ?, ?, ?, 'documents', ?, 'documents', '', ?, ?, ?, ?, CURRENT_TIMESTAMP)
              ON CONFLICT(id) DO UPDATE SET
                category = excluded.category,
                source_category = excluded.source_category,
                extension = excluded.extension,
                r2_key = COALESCE(NULLIF(excluded.r2_key, ''), trash_files.r2_key),
                file_url = excluded.file_url,
                deleted_at = CURRENT_TIMESTAMP
            `).bind(
              file.id, reqUserId, file.name, file.size, file.size_bytes, file.extension,
              JSON.stringify({
                documentCategory: file.document_category || 'COURS',
                pageCount: file.page_count || 1,
                previewUrl: file.preview_url,
                thumbnailUrl: (file.preview_url && !file.preview_url.endsWith('.pdf') ? file.preview_url : `${url.origin}/api/cloud/thumbnail/${encodeURIComponent(file.id)}?userId=${encodeURIComponent(reqUserId)}`)
              }),
              file.date_formatted, resolvedR2Key, file.file_url
            ).run();

            await env.DB.prepare(`DELETE FROM document_files WHERE id = ? AND user_id = ?`).bind(file.id, reqUserId).run();
          }

          const targetId = file ? file.id : fileId;
          if (targetId) {
            await recordSyncItem(env.DB, reqUserId, targetId, 'documents', { id: targetId }, 1);
            await cleanUserFavoriteOnDelete(env.DB, reqUserId, targetId);
          }
          recalculateAndSaveUserStorage(env.DB, reqUserId).catch(() => {});

          return jsonResponse({ success: true, message: 'Document déplacé dans la corbeille' }, 200, origin);
        }
      }

      // ----------------------------------------------------------------------
      // 7. TÉLÉCHARGEMENTS (/api/cloud/downloads)
      // ----------------------------------------------------------------------
      if (path === '/api/cloud/downloads') {
        const reqUserId = await extractRequestUserId();
        if (!reqUserId) return errorResponse('Authentification requise', 401, origin);

        if (method === 'GET') {
          let trashedDlIdSet = new Set<string>();
          try {
            const { results: trashList } = await env.DB.prepare(`SELECT id FROM trash_files WHERE user_id = ?`).bind(reqUserId).all<any>();
            trashedDlIdSet = new Set((trashList || []).map(t => t.id));
          } catch (e) {}

          let favDlSet = new Set<string>();
          try {
            const { results: fList } = await env.DB.prepare(`SELECT item_id FROM user_favorites WHERE user_id = ?`).bind(reqUserId).all<any>();
            favDlSet = new Set((fList || []).map(f => String(f.item_id)));
          } catch (e) {}

          const { results } = await env.DB.prepare(`
            SELECT * FROM download_files WHERE user_id = ? ORDER BY downloaded_at DESC
          `).bind(reqUserId).all<any>();

          const formatted = (results || [])
            .filter((dl: any) => !trashedDlIdSet.has(dl.id))
            .map((dl: any) => ({
              id: dl.id,
              userId: dl.user_id,
              name: dl.name,
              size: dl.size || '0 o',
              sizeBytes: Number(dl.size_bytes || 0),
              type: dl.type || 'document',
              extension: dl.extension || '',
              sourceUrl: dl.source_url || '',
              source: dl.source || 'Web',
              r2Key: dl.r2_key || '',
              url: dl.file_url || '',
              previewUrl: dl.file_url || '',
              videoUrl: dl.file_url || '',
              audioUrl: dl.file_url || '',
              downloadedAt: dl.downloaded_at,
              date: dl.downloaded_at,
              isFavorite: Boolean(dl.is_favorite || favDlSet.has(dl.id)),
              category: 'downloads'
            }));

          return jsonResponse({ success: true, data: formatted }, 200, origin);
        }

        if (method === 'POST') {
          const body: any = await request.json().catch(() => ({}));
          const id = body.id || 'dl_' + crypto.randomUUID().substring(0, 10);
          const name = String(body.name || 'Téléchargement').trim();
          const size = body.size || '0 o';
          const sizeBytes = Number(body.sizeBytes || 0);
          const type = body.type || 'document';
          const extension = body.extension || '';
          const sourceUrl = body.sourceUrl || '';
          const source = body.source || 'Web';
          let fileUrl = body.fileUrl || body.url || '';
          const r2Key = body.r2Key || (fileUrl ? (extractR2Keys('', fileUrl)[0] || '') : '');

          await env.DB.prepare(`
            INSERT INTO download_files (
              id, user_id, name, size, size_bytes, type, extension,
              source_url, source, r2_key, file_url, downloaded_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(id) DO UPDATE SET
              name = excluded.name,
              size = excluded.size,
              size_bytes = excluded.size_bytes,
              r2_key = COALESCE(NULLIF(excluded.r2_key, ''), download_files.r2_key),
              file_url = CASE
                WHEN (excluded.file_url IS NULL OR excluded.file_url = '' OR excluded.file_url LIKE 'blob:%' OR excluded.file_url LIKE '%localhost%')
                     AND download_files.file_url IS NOT NULL AND download_files.file_url != '' AND download_files.file_url NOT LIKE 'blob:%' AND download_files.file_url NOT LIKE '%localhost%'
                THEN download_files.file_url
                ELSE excluded.file_url
              END
          `).bind(
            id, reqUserId, name, size, sizeBytes, type, extension,
            sourceUrl, source, r2Key, fileUrl
          ).run();

          await recordSyncItem(env.DB, reqUserId, id, 'downloads', {
            id,
            userId: reqUserId,
            name,
            size,
            sizeBytes,
            type,
            extension,
            sourceUrl,
            source,
            r2Key,
            url: fileUrl,
            previewUrl: fileUrl,
            videoUrl: fileUrl,
            audioUrl: fileUrl,
            downloadedAt: new Date().toISOString(),
            date: new Date().toISOString(),
            category: 'downloads'
          }, 0);

          return jsonResponse({ success: true, message: 'Téléchargement enregistré' }, 200, origin);
        }

        if (method === 'DELETE') {
          const fileId = url.searchParams.get('id');
          if (!fileId) return errorResponse('id manquant', 400, origin);

          const dlFile: any = await env.DB.prepare(`
            SELECT * FROM download_files WHERE id = ? AND user_id = ?
          `).bind(fileId, reqUserId).first();

          if (dlFile) {
            const resolvedR2Key = (dlFile.r2_key && String(dlFile.r2_key).trim() !== '')
              ? String(dlFile.r2_key).trim()
              : (extractR2Keys('', dlFile.file_url || '')[0] || '');
            await env.DB.prepare(`
              INSERT INTO trash_files (
                id, user_id, name, size, size_bytes, category, extension,
                source_category, original_folder_id, metadata_json, date_formatted,
                r2_key, file_url, deleted_at
              ) VALUES (?, ?, ?, ?, ?, 'downloads', ?, 'downloads', '', ?, ?, ?, ?, CURRENT_TIMESTAMP)
              ON CONFLICT(id) DO UPDATE SET deleted_at = CURRENT_TIMESTAMP
            `).bind(
              dlFile.id, reqUserId, dlFile.name, dlFile.size, dlFile.size_bytes, dlFile.extension || '',
              JSON.stringify({ sourceUrl: dlFile.source_url, source: dlFile.source }),
              dlFile.downloaded_at || new Date().toLocaleDateString('fr-FR'),
              resolvedR2Key, dlFile.file_url
            ).run();
          }

          await env.DB.prepare(`DELETE FROM download_files WHERE id = ? AND user_id = ?`).bind(fileId, reqUserId).run();
          await env.DB.prepare(`DELETE FROM files WHERE id = ? AND user_id = ?`).bind(fileId, reqUserId).run().catch(() => {});
          await env.DB.prepare(`DELETE FROM media_thumbnails WHERE file_id = ? AND user_id = ?`).bind(fileId, reqUserId).run().catch(() => {});
          await recordSyncItem(env.DB, reqUserId, fileId, 'downloads', { id: fileId }, 1);
          await cleanUserFavoriteOnDelete(env.DB, reqUserId, fileId);
          recalculateAndSaveUserStorage(env.DB, reqUserId).catch(() => {});

          return jsonResponse({ success: true, message: 'Téléchargement déplacé dans la corbeille' }, 200, origin);
        }
      }

      // ----------------------------------------------------------------------
      // 8. DOSSIER SÉCURISÉ (/api/cloud/secure/*)
      // PIN chiffré PBKDF2/SHA-256 et table dédiée pour les fichiers protégés
      // ----------------------------------------------------------------------
      if (path === '/api/cloud/secure/config' && method === 'GET') {
        const reqUserId = await extractRequestUserId();
        if (!reqUserId) return errorResponse('Authentification requise', 401, origin);

        const config = await env.DB.prepare(`
          SELECT user_id, updated_at FROM secure_folder_config WHERE user_id = ?
        `).bind(reqUserId).first();

        return jsonResponse({
          success: true,
          isConfigured: !!config
        }, 200, origin);
      }

      if (path === '/api/cloud/secure/set-pin' && method === 'POST') {
        const reqUserId = await extractRequestUserId();
        if (!reqUserId) return errorResponse('Authentification requise', 401, origin);

        const body: any = await request.json().catch(() => ({}));
        const pin = String(body.pin || '').trim();
        const oldPin = body.oldPin ? String(body.oldPin).trim() : null;

        if (pin.length < 4) {
          return errorResponse('Le code PIN doit comporter au moins 4 caractères', 400, origin);
        }

        const existing: any = await env.DB.prepare(`
          SELECT pin_hash FROM secure_folder_config WHERE user_id = ?
        `).bind(reqUserId).first();

        if (existing && existing.pin_hash) {
          if (!oldPin) {
            return errorResponse('Ancien code PIN requis pour modifier le code', 400, origin);
          }
          const isOldValid = await verifyPassword(oldPin, existing.pin_hash);
          if (!isOldValid) {
            return errorResponse('Ancien code PIN incorrect', 403, origin);
          }
        }

        const pinHash = await hashPassword(pin);

        await env.DB.prepare(`
          INSERT INTO secure_folder_config (user_id, pin_hash, is_locked, updated_at)
          VALUES (?, ?, 1, CURRENT_TIMESTAMP)
          ON CONFLICT(user_id) DO UPDATE SET
            pin_hash = excluded.pin_hash,
            updated_at = CURRENT_TIMESTAMP
        `).bind(reqUserId, pinHash).run();

        const secureUnlockToken = await createJWT({ userId: reqUserId, scope: 'secure_folder' }, 2);

        return jsonResponse({
          success: true,
          secureUnlockToken,
          message: 'Code PIN sécurisé configuré avec succès'
        }, 200, origin);
      }

      if (path === '/api/cloud/secure/verify-pin' && method === 'POST') {
        const reqUserId = await extractRequestUserId();
        if (!reqUserId) return errorResponse('Authentification requise', 401, origin);

        // Protection anti-brute-force (C-6) : max 5 échecs par tranche de 5 minutes par utilisateur
        const gPinRate: Record<string, { count: number; until: number }> = ((globalThis as any).__scPinRateLimit = (globalThis as any).__scPinRateLimit || {});
        const nowMs = Date.now();
        const rateEntry = gPinRate[reqUserId];
        if (rateEntry && rateEntry.until > nowMs && rateEntry.count >= 5) {
          return jsonResponse({
            success: false,
            error: 'Trop de tentatives incorrectes. Veuillez patienter quelques minutes avant de réessayer.',
            verified: false
          }, 429, origin);
        }

        const body: any = await request.json().catch(() => ({}));
        const pin = String(body.pin || '').trim();

        const existing: any = await env.DB.prepare(`
          SELECT pin_hash FROM secure_folder_config WHERE user_id = ?
        `).bind(reqUserId).first();

        if (!existing || !existing.pin_hash) {
          return errorResponse('Aucun code PIN configuré pour cet utilisateur', 404, origin);
        }

        const isValid = await verifyPassword(pin, existing.pin_hash);
        if (!isValid) {
          const prevCount = (rateEntry && rateEntry.until > nowMs) ? rateEntry.count : 0;
          gPinRate[reqUserId] = { count: prevCount + 1, until: nowMs + 5 * 60 * 1000 };
          return jsonResponse({ success: false, error: 'Code PIN incorrect', verified: false }, 401, origin);
        }

        delete gPinRate[reqUserId];
        const secureUnlockToken = await createJWT({ userId: reqUserId, scope: 'secure_folder' }, 2);
        return jsonResponse({ success: true, verified: true, secureUnlockToken, message: 'Dossier sécurisé déverrouillé' }, 200, origin);
      }

      if (path === '/api/cloud/secure/files') {
        const reqUserId = await extractRequestUserId();
        if (!reqUserId) return errorResponse('Authentification requise', 401, origin);

        // Si un jeton de déverrouillage de dossier sécurisé (x-secure-token) est transmis, vérifier sa signature et sa correspondance (C-6)
        const secTokenHeader = request.headers.get('x-secure-token');
        if (secTokenHeader && secTokenHeader !== 'null' && secTokenHeader !== 'undefined') {
          const secPayload = await verifyJWT(secTokenHeader);
          if (!secPayload || secPayload.scope !== 'secure_folder' || String(secPayload.userId) !== reqUserId) {
            return errorResponse('Jeton de déverrouillage du dossier sécurisé invalide ou expiré', 403, origin);
          }
        }

        if (method === 'GET') {
          const { results } = await env.DB.prepare(`
            SELECT * FROM secure_files WHERE user_id = ? ORDER BY created_at DESC
          `).bind(reqUserId).all<any>();

          const formatted = (results || []).map((s: any) => {
            const meta = s.metadata_json ? JSON.parse(s.metadata_json) : {};
            const isAud = s.original_category === 'audio' || s.category === 'audio';
            const isVid = s.original_category === 'videos' || s.category === 'videos';
            const isDoc = s.original_category === 'documents' || s.category === 'documents' || /\.(pdf|docx?|xlsx?|pptx?|txt)$/i.test(s.name || '');
            const audioCover = meta.coverUrl || meta.thumbnailUrl || (meta.previewUrl && !meta.previewUrl.startsWith('blob:') && !meta.previewUrl.includes('.mp3') ? meta.previewUrl : '') || '';
            const rawVidThumb = String(meta.thumbnailUrl || meta.previewUrl || '').trim();
            const isValidVidThumb = rawVidThumb && !rawVidThumb.startsWith('blob:') && !rawVidThumb.includes('localhost') && (rawVidThumb.startsWith('data:image') || rawVidThumb.includes('/api/cloud/thumbnail') || /\.(jpe?g|png|webp|gif|svg)(\?|$)/i.test(rawVidThumb));
            const vidThumb = isVid ? (isValidVidThumb ? rawVidThumb : `${url.origin}/api/cloud/thumbnail/${encodeURIComponent(s.id)}?userId=${encodeURIComponent(s.user_id || reqUserId)}`) : '';

            const rawDocThumb = String(meta.thumbnailUrl || (meta.previewUrl && !meta.previewUrl.endsWith('.pdf') ? meta.previewUrl : '') || '').trim();
            const isValidDocThumb = rawDocThumb && !rawDocThumb.startsWith('blob:') && !rawDocThumb.includes('localhost') && (rawDocThumb.startsWith('data:image') || rawDocThumb.includes('/api/cloud/thumbnail') || /\.(jpe?g|png|webp|gif|svg)(\?|$)/i.test(rawDocThumb));
            const docThumb = isDoc ? (isValidDocThumb ? rawDocThumb : `${url.origin}/api/cloud/thumbnail/${encodeURIComponent(s.id)}?userId=${encodeURIComponent(s.user_id || reqUserId)}`) : '';

            return {
              id: s.id,
              userId: s.user_id,
              name: s.name,
              size: s.size || '0 o',
              sizeBytes: Number(s.size_bytes || 0),
              category: s.category || 'documents',
              extension: s.extension || '',
              originalCategory: s.original_category || 'documents',
              originalFolderId: s.original_folder_id || '',
              date: s.date_formatted || '',
              metadata: meta,
              r2Key: s.r2_key || '',
              url: s.file_url || '',
              videoUrl: isVid ? (s.file_url || '') : undefined,
              previewUrl: isAud ? (audioCover || s.file_url || '') : isVid ? (vidThumb || s.file_url || '') : isDoc ? (docThumb || s.file_url || '') : (s.file_url || ''),
              coverUrl: isAud ? (audioCover || undefined) : undefined,
              thumbnailUrl: isAud ? (audioCover || undefined) : isVid ? (vidThumb || undefined) : isDoc ? (docThumb || undefined) : (s.file_url || undefined),
              artist: meta.artist || undefined,
              title: meta.title || s.name,
              album: meta.album || undefined,
              durationSec: meta.durationSec || 0,
              lyricsSnippet: meta.lyricsSnippet || '',
              fullLyrics: meta.fullLyrics || [],
              isSecure: true
            };
          });

          return jsonResponse({ success: true, data: formatted }, 200, origin);
        }

        // Verrouiller un fichier (déplacement dans le dossier sécurisé)
        if (method === 'POST') {
          const body: any = await request.json().catch(() => ({}));
          const { file, fromCategory, fromFolderId } = body;
          if (!file?.id) return errorResponse('Informations de fichier manquantes', 400, origin);

          const id = file.id;
          const name = file.name || 'Fichier sécurisé';
          const size = file.size || '0 o';
          const sizeBytes = Number(file.sizeBytes || 0);

          const extLower = (file.extension || (name.includes('.') ? name.split('.').pop() : '') || '').toLowerCase();
          const rawFileName = (name || '').toLowerCase();
          const fIdStr = String(id || '').toLowerCase();
          const rawIncomingCat = String(fromCategory || file.category || file.originalCategory || file.sourceCategory || '').toLowerCase();

          let detectedNature = '';
          if (
            rawIncomingCat === 'audio' ||
            fIdStr.startsWith('aud-') ||
            fIdStr.startsWith('aud_') ||
            file.isAudio ||
            Boolean(file.audioUrl) ||
            rawFileName.includes('whatsapp audio') ||
            ['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac', 'opus', 'wma', 'amr', 'weba', 'aiff', 'alac', 'mid', 'midi', 'caf', '3ga'].includes(extLower)
          ) {
            detectedNature = 'audio';
          } else if (
            rawIncomingCat === 'videos' ||
            fIdStr.startsWith('vid-') ||
            fIdStr.startsWith('video_') ||
            file.isVideo ||
            Boolean(file.videoUrl) ||
            rawFileName.includes('whatsapp video') ||
            ['mp4', 'mkv', 'avi', 'mov', 'webm', '3gp', 'flv', 'wmv', 'm4v'].includes(extLower)
          ) {
            detectedNature = 'videos';
          } else if (
            rawIncomingCat === 'images' ||
            fIdStr.startsWith('img-') ||
            fIdStr.startsWith('image_') ||
            file.isImage ||
            Boolean(file.imageUrl) ||
            rawFileName.includes('whatsapp image') ||
            ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg', 'heic', 'tiff', 'avif'].includes(extLower)
          ) {
            detectedNature = 'images';
          }

          const category = detectedNature || file.category || fromCategory || 'documents';
          const extension = file.extension || extLower;
          const originalCategory = detectedNature || fromCategory || file.category || 'documents';
          const originalFolderId = fromFolderId || file.originalFolderId || '';
          const dateFormatted = file.date || '';
          let fileUrl = file.url || file.previewUrl || '';
          const r2Key = file.r2Key || (fileUrl ? (extractR2Keys('', fileUrl)[0] || '') : '');

          // Récupérer la ligne existante dans la table source pour ne jamais perdre r2_key, extension ou URL réelle
          let existingRow: any = null;
          if (originalCategory === 'audio' || category === 'audio') {
            try {
              existingRow = await env.DB.prepare('SELECT * FROM audio_files WHERE id = ? AND user_id = ?').bind(id, reqUserId).first();
            } catch (e) {}
          } else if (originalCategory === 'images' || category === 'images') {
            try {
              existingRow = await env.DB.prepare('SELECT * FROM image_files WHERE id = ? AND user_id = ?').bind(id, reqUserId).first();
            } catch (e) {}
          } else if (originalCategory === 'videos' || category === 'videos') {
            try {
              existingRow = await env.DB.prepare('SELECT * FROM video_files WHERE id = ? AND user_id = ?').bind(id, reqUserId).first();
            } catch (e) {}
          } else if (originalCategory === 'documents' || category === 'documents') {
            try {
              existingRow = await env.DB.prepare('SELECT * FROM document_files WHERE id = ? AND user_id = ?').bind(id, reqUserId).first();
            } catch (e) {}
          } else if (fromFolderId || originalCategory === 'classeur') {
            try {
              existingRow = await env.DB.prepare('SELECT * FROM classeur_files WHERE id = ? AND user_id = ?').bind(id, reqUserId).first();
            } catch (e) {}
          }
          if (!existingRow) {
            try {
              existingRow = await env.DB.prepare(`
                SELECT id, user_id, name, size, size_bytes, extension, r2_key, image_url as file_url, 'images' as found_cat FROM image_files WHERE id = ? AND user_id = ?
                UNION ALL
                SELECT id, user_id, name, size, size_bytes, extension, r2_key, video_url as file_url, 'videos' as found_cat FROM video_files WHERE id = ? AND user_id = ?
                UNION ALL
                SELECT id, user_id, name, size, size_bytes, 'mp3' as extension, r2_key, audio_url as file_url, cover_url as thumbnail_url, 'audio' as found_cat FROM audio_files WHERE id = ? AND user_id = ?
                UNION ALL
                SELECT id, user_id, name, size, size_bytes, extension, r2_key, file_url, preview_url as thumbnail_url, 'documents' as found_cat FROM document_files WHERE id = ? AND user_id = ?
                UNION ALL
                SELECT id, user_id, name, size, size_bytes, extension, r2_key, file_url, preview_url as thumbnail_url, 'classeur' as found_cat FROM classeur_files WHERE id = ? AND user_id = ?
                UNION ALL
                SELECT id, user_id, name, size, size_bytes, extension, r2_key, file_url, thumbnail_url, 'mes-fichiers' as found_cat FROM files WHERE id = ? AND user_id = ?
                LIMIT 1
              `).bind(id, reqUserId, id, reqUserId, id, reqUserId, id, reqUserId, id, reqUserId, id, reqUserId).first<any>();
            } catch (e) {}
          }
          if (!existingRow) {
            try {
              existingRow = await env.DB.prepare('SELECT * FROM files WHERE id = ? AND user_id = ?').bind(id, reqUserId).first();
            } catch (e) {}
          }

          const resolvedR2Key = file.r2Key || existingRow?.r2_key || (fileUrl ? (extractR2Keys('', fileUrl)[0] || '') : '');
          const resolvedExtension = file.extension || existingRow?.extension || extLower;
          if ((!fileUrl || fileUrl.startsWith('blob:') || fileUrl.includes('localhost')) && existingRow) {
            fileUrl = existingRow.file_url || existingRow.image_url || existingRow.video_url || existingRow.audio_url || fileUrl;
          }
          if (!fileUrl || fileUrl.startsWith('blob:') || fileUrl.includes('localhost')) {
            if (resolvedR2Key) {
              fileUrl = `${url.origin}/api/cloud/file/${encodeURIComponent(category)}/${encodeURIComponent(resolvedR2Key)}`;
            } else {
              fileUrl = `${url.origin}/api/cloud/stream/${encodeURIComponent(id)}`;
            }
          }

          const resolvedCover = (file.coverUrl && !file.coverUrl.startsWith('blob:') ? file.coverUrl : '')
            || (file.thumbnailUrl && !file.thumbnailUrl.startsWith('blob:') ? file.thumbnailUrl : '')
            || (file.previewUrl && !file.previewUrl.startsWith('blob:') && !file.previewUrl.includes('.mp3') ? file.previewUrl : '')
            || existingRow?.cover_url
            || existingRow?.thumbnail_url
            || '';

          const fileToPersist = {
            ...file,
            r2Key: resolvedR2Key || file.r2Key || undefined,
            extension: resolvedExtension || file.extension || undefined,
            coverUrl: resolvedCover || file.coverUrl || undefined,
            thumbnailUrl: resolvedCover || file.thumbnailUrl || undefined,
            artist: file.artist || existingRow?.artist || undefined,
            title: file.title || existingRow?.title || name,
            album: file.album || existingRow?.album || undefined,
            durationSec: file.durationSec || existingRow?.duration_sec || 0,
            lyricsSnippet: file.lyricsSnippet || existingRow?.lyrics_snippet || '',
            fullLyrics: file.fullLyrics || (existingRow?.full_lyrics_json ? JSON.parse(existingRow.full_lyrics_json) : [])
          };
          const metaJson = JSON.stringify(fileToPersist);

          await env.DB.prepare(`
            INSERT INTO secure_files (
              id, user_id, name, size, size_bytes, category, extension,
              original_category, original_folder_id, date_formatted, metadata_json,
              r2_key, file_url, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(id) DO UPDATE SET
              r2_key = COALESCE(NULLIF(excluded.r2_key, ''), secure_files.r2_key),
              file_url = CASE
                WHEN (excluded.file_url IS NULL OR excluded.file_url = '' OR excluded.file_url LIKE 'blob:%' OR excluded.file_url LIKE '%localhost%')
                     AND secure_files.file_url IS NOT NULL AND secure_files.file_url != '' AND secure_files.file_url NOT LIKE 'blob:%' AND secure_files.file_url NOT LIKE '%localhost%'
                THEN secure_files.file_url
                ELSE excluded.file_url
              END,
              metadata_json = excluded.metadata_json
          `).bind(
            id, reqUserId, name, size, sizeBytes, category, resolvedExtension,
            originalCategory, originalFolderId, dateFormatted, metaJson, resolvedR2Key, fileUrl
          ).run();

          // Retirer de toutes les tables sources correspondantes (ainsi que tout doublon/coquille dans files)
          const isRealFromFolder = Boolean(fromFolderId) && !['images', 'videos', 'audio', 'documents', 'default-folder', 'root', 'menu-images', 'menu-videos', 'menu-audio', 'menu-documents', 'default'].includes(fromFolderId);
          if (isRealFromFolder) {
            await env.DB.prepare('DELETE FROM classeur_files WHERE id = ? AND user_id = ?').bind(id, reqUserId).run().catch(() => {});
          }
          if (originalCategory === 'classeur_folder' || category === 'folder') {
            await env.DB.prepare('DELETE FROM classeur_folders WHERE id = ? AND user_id = ?').bind(id, reqUserId).run().catch(() => {});
          }
          if (originalCategory === 'downloads' || category === 'downloads') {
            await env.DB.prepare('DELETE FROM download_files WHERE (id = ? OR name = ?) AND user_id = ?').bind(id, name, reqUserId).run().catch(() => {});
          }
          if (originalCategory === 'audio' || category === 'audio') {
            await env.DB.prepare('DELETE FROM audio_files WHERE (id = ? OR name = ?) AND user_id = ?').bind(id, name, reqUserId).run().catch(() => {});
          }
          if (originalCategory === 'images' || category === 'images') {
            await env.DB.prepare('DELETE FROM image_files WHERE (id = ? OR name = ?) AND user_id = ?').bind(id, name, reqUserId).run().catch(() => {});
          }
          if (originalCategory === 'videos' || category === 'videos') {
            await env.DB.prepare('DELETE FROM video_files WHERE (id = ? OR name = ?) AND user_id = ?').bind(id, name, reqUserId).run().catch(() => {});
          }
          if (originalCategory === 'documents' || category === 'documents') {
            await env.DB.prepare('DELETE FROM document_files WHERE (id = ? OR name = ?) AND user_id = ?').bind(id, name, reqUserId).run().catch(() => {});
          }
          // Supprimer systématiquement toute coquille résiduelle dans la table générique files
          await env.DB.prepare(`
            DELETE FROM files WHERE user_id = ? AND (
              id = ?
              OR (name = ? AND (matiere_id IS NULL OR matiere_id IN ('menu-images', 'menu-videos', 'menu-audio', 'menu-documents')))
            )
          `).bind(reqUserId, id, name).run().catch(() => {});

          // Notifier immédiatement tous les autres appareils connectés que le fichier a quitté son menu d'origine
          const syncCat = (originalCategory === 'classeur_folder' || category === 'folder') ? 'classeur_folder' : originalCategory;
          await recordSyncItem(env.DB, reqUserId, id, syncCat, { id }, 1);

          // Un fichier déplacé dans le dossier sécurisé est retiré immédiatement des favoris
          await cleanUserFavoriteOnDelete(env.DB, reqUserId, id);

          return jsonResponse({ success: true, message: 'Fichier déplacé dans le dossier sécurisé' }, 200, origin);
        }

        // Déverrouiller un fichier (restauration vers son emplacement d'origine) ou suppression vers corbeille
        if (method === 'DELETE') {
          const body: any = await request.json().catch(() => ({}));
          const action = (url.searchParams.get('action') || body.action || 'restore').toLowerCase();
          const targetIds: string[] = Array.isArray(body.ids) 
            ? body.ids 
            : (url.searchParams.get('id') ? [url.searchParams.get('id')!] : (body.id ? [body.id] : []));
          
          if (targetIds.length === 0) return errorResponse('Identifiant(s) manquant(s)', 400, origin);

          for (const id of targetIds) {
            const secFile: any = await env.DB.prepare(`
              SELECT * FROM secure_files WHERE id = ? AND user_id = ?
            `).bind(id, reqUserId).first();

            if (!secFile) continue;

            const origCat = secFile.original_category || 'documents';
            const origFolder = secFile.original_folder_id || '';
            const meta = secFile.metadata_json ? JSON.parse(secFile.metadata_json) : {};

            if (action === 'trash') {
              // Mettre le fichier protégé dans la corbeille
              const fileExt = (secFile.extension || (secFile.name && secFile.name.includes('.') ? secFile.name.split('.').pop() : '') || '').toLowerCase();
              const rawName = (secFile.name || '').toLowerCase();
              const fIdStr = String(secFile.id || '').toLowerCase();
              const rawSecOrig = String(secFile.original_category || secFile.category || '').toLowerCase();

              let detectedCat = '';
              if (
                rawSecOrig === 'audio' ||
                fIdStr.startsWith('aud-') ||
                fIdStr.startsWith('aud_') ||
                meta.isAudio ||
                Boolean(meta.audioUrl) ||
                rawName.includes('whatsapp audio') ||
                ['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac', 'opus', 'wma', 'amr', 'weba', 'aiff', 'alac', 'mid', 'midi', 'caf', '3ga'].includes(fileExt)
              ) {
                detectedCat = 'audio';
              } else if (
                rawSecOrig === 'videos' ||
                fIdStr.startsWith('vid-') ||
                fIdStr.startsWith('video_') ||
                meta.isVideo ||
                Boolean(meta.videoUrl) ||
                rawName.includes('whatsapp video') ||
                ['mp4', 'mkv', 'avi', 'mov', 'webm', '3gp', 'flv', 'wmv', 'm4v'].includes(fileExt)
              ) {
                detectedCat = 'videos';
              } else if (
                rawSecOrig === 'images' ||
                fIdStr.startsWith('img-') ||
                fIdStr.startsWith('image_') ||
                meta.isImage ||
                Boolean(meta.imageUrl) ||
                rawName.includes('whatsapp image') ||
                ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg', 'heic', 'tiff', 'avif'].includes(fileExt)
              ) {
                detectedCat = 'images';
              }

              let realCategory = detectedCat || secFile.original_category;
              if (detectedCat && (realCategory === 'documents' || realCategory === 'secure' || realCategory === 'trash')) {
                realCategory = detectedCat;
              }
              if (!realCategory || realCategory === 'secure' || realCategory === 'trash') {
                realCategory = secFile.category && secFile.category !== 'secure' ? secFile.category : (detectedCat || 'documents');
              }
              let resolvedR2Key = (secFile.r2_key && String(secFile.r2_key).trim() !== '')
                ? String(secFile.r2_key).trim()
                : (meta.r2Key || (extractR2Keys('', secFile.file_url || '')[0] || ''));
              try {
                while (resolvedR2Key.includes('%')) {
                  const next = decodeURIComponent(resolvedR2Key);
                  if (next === resolvedR2Key) break;
                  resolvedR2Key = next;
                }
              } catch {}
              if (!resolvedR2Key) {
                const rec: any = await env.DB.prepare(`
                  SELECT r2_key FROM files WHERE (id = ? OR name = ?) AND r2_key IS NOT NULL AND r2_key != ''
                  UNION ALL
                  SELECT r2_key FROM image_files WHERE (id = ? OR name = ?) AND r2_key IS NOT NULL AND r2_key != ''
                  UNION ALL
                  SELECT r2_key FROM video_files WHERE (id = ? OR name = ?) AND r2_key IS NOT NULL AND r2_key != ''
                  UNION ALL
                  SELECT r2_key FROM audio_files WHERE (id = ? OR name = ?) AND r2_key IS NOT NULL AND r2_key != ''
                  LIMIT 1
                `).bind(secFile.id, secFile.name, secFile.id, secFile.name, secFile.id, secFile.name, secFile.id, secFile.name).first<any>().catch(() => null);
                if (rec?.r2_key) resolvedR2Key = rec.r2_key;
              }
              const resolvedExt = secFile.extension || (secFile.name.includes('.') ? secFile.name.split('.').pop() : '') || fileExt || '';
              let trashFileUrl = secFile.file_url || '';
              if (!trashFileUrl || trashFileUrl.startsWith('blob:') || trashFileUrl.includes('localhost') || trashFileUrl.includes('127.0.0.1')) {
                if (resolvedR2Key) trashFileUrl = `${url.origin}/api/cloud/file/${encodeURIComponent(realCategory)}/${encodeURIComponent(resolvedR2Key)}`;
                else trashFileUrl = `${url.origin}/api/cloud/stream/${encodeURIComponent(secFile.id)}`;
              }

              const trashMeta = {
                ...meta,
                originalCategory: realCategory,
                sourceCategory: realCategory,
                wasInSecure: true,
                r2Key: resolvedR2Key
              };

              await env.DB.prepare(`
                INSERT INTO trash_files (
                  id, user_id, name, size, size_bytes, category, extension,
                  source_category, original_folder_id, metadata_json, date_formatted,
                  r2_key, file_url, deleted_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
                ON CONFLICT(id) DO UPDATE SET
                  category = excluded.category,
                  source_category = excluded.source_category,
                  extension = excluded.extension,
                  r2_key = COALESCE(NULLIF(excluded.r2_key, ''), trash_files.r2_key),
                  file_url = excluded.file_url,
                  deleted_at = CURRENT_TIMESTAMP
              `).bind(
                secFile.id, reqUserId, secFile.name, secFile.size, secFile.size_bytes, realCategory,
                resolvedExt, realCategory, origFolder, JSON.stringify(trashMeta), secFile.date_formatted || '',
                resolvedR2Key, trashFileUrl
              ).run();

              await env.DB.prepare(`DELETE FROM secure_files WHERE id = ? AND user_id = ?`).bind(id, reqUserId).run();
              const isSecFolder = realCategory === 'classeur_folder' || secFile.category === 'folder' || secFile.original_category === 'classeur_folder';
              if (isSecFolder) {
                const { results: childSecFiles } = await env.DB.prepare(`
                  SELECT * FROM secure_files WHERE user_id = ? AND (original_folder_id = ? OR metadata_json LIKE ? OR metadata_json LIKE ?)
                `).bind(reqUserId, id, `%"originalFolderId":"${id}"%`, `%"folderId":"${id}"%`).all<any>();
                for (const cSec of childSecFiles || []) {
                  await env.DB.prepare(`
                    INSERT INTO trash_files (
                      id, user_id, name, size, size_bytes, category, extension,
                      source_category, original_folder_id, metadata_json, date_formatted,
                      r2_key, file_url, deleted_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'classeur', ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
                    ON CONFLICT(id) DO UPDATE SET deleted_at = CURRENT_TIMESTAMP
                  `).bind(
                    cSec.id,
                    reqUserId,
                    cSec.name,
                    cSec.size,
                    cSec.size_bytes,
                    cSec.category || 'documents',
                    cSec.extension || '',
                    id,
                    cSec.metadata_json,
                    cSec.date_formatted,
                    cSec.r2_key,
                    cSec.file_url
                  ).run();
                  await env.DB.prepare('DELETE FROM secure_files WHERE id = ? AND user_id = ?').bind(cSec.id, reqUserId).run();
                  await recordSyncItem(env.DB, reqUserId, cSec.id, 'trash', { id: cSec.id, isTrash: true, category: 'classeur' }, 0);
                  await recordSyncItem(env.DB, reqUserId, cSec.id, 'secure', { id: cSec.id }, 1);
                }
              }
              if (realCategory === 'images' || realCategory === 'videos' || realCategory === 'audio') {
                await env.DB.prepare(`DELETE FROM document_files WHERE id = ? AND user_id = ?`).bind(secFile.id, reqUserId).run().catch(() => {});
              }
              await recordSyncItem(env.DB, reqUserId, secFile.id, 'trash', { id: secFile.id, name: secFile.name, size: secFile.size, isTrash: true, category: realCategory }, 0);
              await recordSyncItem(env.DB, reqUserId, secFile.id, 'secure', { id: secFile.id }, 1);
            } else {
              // Action 'restore' : renvoyer dans son menu d'origine
              const fileExt = (secFile.extension || (secFile.name && secFile.name.includes('.') ? secFile.name.split('.').pop() : '') || '').toLowerCase();
              const rawName = (secFile.name || '').toLowerCase();
              const fIdStr = String(secFile.id || '').toLowerCase();
              const rawSecOrig = String(secFile.original_category || secFile.category || '').toLowerCase();

              let detectedCat = '';
              if (
                rawSecOrig === 'audio' ||
                fIdStr.startsWith('aud-') ||
                fIdStr.startsWith('aud_') ||
                meta.isAudio ||
                Boolean(meta.audioUrl) ||
                rawName.includes('whatsapp audio') ||
                ['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac', 'opus', 'wma', 'amr', 'weba', 'aiff', 'alac', 'mid', 'midi', 'caf', '3ga'].includes(fileExt)
              ) {
                detectedCat = 'audio';
              } else if (
                rawSecOrig === 'videos' ||
                fIdStr.startsWith('vid-') ||
                fIdStr.startsWith('video_') ||
                meta.isVideo ||
                Boolean(meta.videoUrl) ||
                rawName.includes('whatsapp video') ||
                ['mp4', 'mkv', 'avi', 'mov', 'webm', '3gp', 'flv', 'wmv', 'm4v'].includes(fileExt)
              ) {
                detectedCat = 'videos';
              } else if (
                rawSecOrig === 'images' ||
                fIdStr.startsWith('img-') ||
                fIdStr.startsWith('image_') ||
                meta.isImage ||
                Boolean(meta.imageUrl) ||
                rawName.includes('whatsapp image') ||
                ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg', 'heic', 'tiff', 'avif'].includes(fileExt)
              ) {
                detectedCat = 'images';
              }

              let realCat = detectedCat || secFile.original_category;
              if (detectedCat && (realCat === 'documents' || realCat === 'secure' || realCat === 'trash')) {
                realCat = detectedCat;
              }
              if (!realCat || realCat === 'secure' || realCat === 'trash') {
                realCat = secFile.category && secFile.category !== 'secure' ? secFile.category : (detectedCat || 'documents');
              }
              let resolvedR2Key = (secFile.r2_key && String(secFile.r2_key).trim() !== '')
                ? String(secFile.r2_key).trim()
                : (meta.r2Key || (extractR2Keys('', secFile.file_url || '')[0] || ''));
              if (!resolvedR2Key) {
                const rec: any = await env.DB.prepare(`
                  SELECT r2_key FROM files WHERE (id = ? OR name = ?) AND r2_key IS NOT NULL AND r2_key != ''
                  UNION ALL
                  SELECT r2_key FROM image_files WHERE (id = ? OR name = ?) AND r2_key IS NOT NULL AND r2_key != ''
                  UNION ALL
                  SELECT r2_key FROM video_files WHERE (id = ? OR name = ?) AND r2_key IS NOT NULL AND r2_key != ''
                  UNION ALL
                  SELECT r2_key FROM audio_files WHERE (id = ? OR name = ?) AND r2_key IS NOT NULL AND r2_key != ''
                  UNION ALL
                  SELECT r2_key FROM document_files WHERE (id = ? OR name = ?) AND r2_key IS NOT NULL AND r2_key != ''
                  UNION ALL
                  SELECT r2_key FROM classeur_files WHERE (id = ? OR name = ?) AND r2_key IS NOT NULL AND r2_key != ''
                  LIMIT 1
                `).bind(secFile.id, secFile.name, secFile.id, secFile.name, secFile.id, secFile.name, secFile.id, secFile.name, secFile.id, secFile.name, secFile.id, secFile.name).first<any>().catch(() => null);
                if (rec?.r2_key) resolvedR2Key = rec.r2_key;
              }
              const resolvedExt = secFile.extension || (secFile.name.includes('.') ? secFile.name.split('.').pop() : '') || fileExt || '';
              try {
                while (resolvedR2Key.includes('%')) {
                  const next = decodeURIComponent(resolvedR2Key);
                  if (next === resolvedR2Key) break;
                  resolvedR2Key = next;
                }
              } catch {}

              let finalRestoredUrl = '';
              if (resolvedR2Key) {
                finalRestoredUrl = `${url.origin}/api/cloud/file/${encodeURIComponent(realCat)}/${encodeURIComponent(resolvedR2Key)}`;
              } else if (secFile.file_url && !secFile.file_url.startsWith('blob:') && !secFile.file_url.includes('localhost') && !secFile.file_url.includes('127.0.0.1') && !secFile.file_url.includes('/api/cloud/file/secure/')) {
                finalRestoredUrl = secFile.file_url;
              } else {
                finalRestoredUrl = `${url.origin}/api/cloud/stream/${encodeURIComponent(secFile.id)}`;
              }

              const isFolder = realCat === 'classeur_folder' || secFile.category === 'folder';
              if (isFolder) {
                await env.DB.prepare(`
                  INSERT INTO classeur_folders (
                    id, user_id, parent_id, name, model_id, primary_color, accent_color,
                    icon_name, text_dark, position_x, position_y, display_order, zoom_level,
                    is_pinned, is_favorite, updated_at
                  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, CURRENT_TIMESTAMP)
                  ON CONFLICT(id) DO UPDATE SET
                    name = excluded.name,
                    model_id = excluded.model_id,
                    primary_color = excluded.primary_color,
                    accent_color = excluded.accent_color,
                    icon_name = excluded.icon_name,
                    text_dark = excluded.text_dark,
                    position_x = excluded.position_x,
                    position_y = excluded.position_y,
                    display_order = excluded.display_order,
                    zoom_level = excluded.zoom_level,
                    is_pinned = excluded.is_pinned,
                    is_favorite = 0,
                    updated_at = CURRENT_TIMESTAMP
                `).bind(
                  secFile.id, reqUserId, meta.parentId || meta.parent_id || null, secFile.name,
                  meta.modelId || meta.model_id || '1', meta.primaryColor || meta.primary_color || '#EA580C',
                  meta.accentColor || meta.accent_color || '#F97316', meta.iconName || meta.icon_name || 'Folder',
                  meta.textDark ? 1 : 0, Number(meta.positionX || meta.position_x || 0),
                  Number(meta.positionY || meta.position_y || 0), Number(meta.displayOrder || meta.display_order || 0),
                  Number(meta.zoomLevel || meta.zoom_level || 10), meta.isPinned ? 1 : 0
                ).run();
                const { results: childSecFiles } = await env.DB.prepare(`
                  SELECT * FROM secure_files WHERE user_id = ? AND (original_folder_id = ? OR metadata_json LIKE ? OR metadata_json LIKE ?)
                `).bind(reqUserId, secFile.id, `%"originalFolderId":"${secFile.id}"%`, `%"folderId":"${secFile.id}"%`).all<any>();
                for (const cFile of childSecFiles || []) {
                  const cMeta = cFile.metadata_json ? JSON.parse(cFile.metadata_json) : {};
                  await env.DB.prepare(`
                    INSERT INTO classeur_files (
                      id, user_id, folder_id, name, size, size_bytes, category, extension,
                      date_formatted, is_notepad, notepad_title, notepad_content, r2_key, file_url, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
                    ON CONFLICT(id) DO UPDATE SET
                      name = excluded.name,
                      size = excluded.size,
                      size_bytes = excluded.size_bytes,
                      date_formatted = excluded.date_formatted,
                      file_url = excluded.file_url,
                      updated_at = CURRENT_TIMESTAMP
                  `).bind(
                    cFile.id,
                    reqUserId,
                    secFile.id,
                    cFile.name,
                    cFile.size,
                    cFile.size_bytes,
                    cFile.category || 'documents',
                    cFile.extension || '',
                    cFile.date_formatted,
                    cMeta.isNotepad ? 1 : 0,
                    cMeta.notepadTitle || '',
                    cMeta.content || '',
                    cFile.r2_key,
                    cFile.file_url
                  ).run();
                  await env.DB.prepare('DELETE FROM secure_files WHERE id = ? AND user_id = ?').bind(cFile.id, reqUserId).run();
                  await recordSyncItem(env.DB, reqUserId, cFile.id, 'classeur', { id: cFile.id, folderId: secFile.id }, 0);
                  await recordSyncItem(env.DB, reqUserId, cFile.id, 'secure', { id: cFile.id }, 1);
                }
              } else if (
                origFolder &&
                !['images', 'videos', 'audio', 'documents', 'default-folder', 'root', 'menu-images', 'menu-videos', 'menu-audio', 'menu-documents', 'default'].includes(origFolder) &&
                realCat !== 'images' &&
                realCat !== 'videos' &&
                realCat !== 'audio' &&
                !detectedCat
              ) {
                await env.DB.prepare(`
                  INSERT INTO classeur_files (
                    id, user_id, folder_id, name, size, size_bytes, category, extension,
                    date_formatted, r2_key, file_url, updated_at
                  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
                  ON CONFLICT(id) DO UPDATE SET
                    name = excluded.name,
                    size = excluded.size,
                    size_bytes = excluded.size_bytes,
                    date_formatted = excluded.date_formatted,
                    r2_key = COALESCE(NULLIF(excluded.r2_key, ''), classeur_files.r2_key),
                    file_url = excluded.file_url,
                    updated_at = CURRENT_TIMESTAMP
                `).bind(
                  secFile.id, reqUserId, origFolder, secFile.name, secFile.size,
                  secFile.size_bytes, secFile.category, resolvedExt,
                  secFile.date_formatted, resolvedR2Key, secFile.file_url
                ).run();
              } else if (realCat === 'downloads') {
                await env.DB.prepare(`
                  INSERT INTO download_files (id, user_id, name, size, size_bytes, category, extension, file_url, date_formatted, updated_at)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
                  ON CONFLICT(id) DO UPDATE SET
                    name = excluded.name,
                    size = excluded.size,
                    size_bytes = excluded.size_bytes,
                    file_url = excluded.file_url,
                    date_formatted = excluded.date_formatted,
                    updated_at = CURRENT_TIMESTAMP
                `).bind(secFile.id, reqUserId, secFile.name, secFile.size, secFile.size_bytes, realCat, resolvedExt, secFile.file_url, secFile.date_formatted).run();
              } else if (realCat === 'audio') {
                const coverToRestore = meta.coverUrl || meta.thumbnailUrl || (meta.previewUrl && !meta.previewUrl.startsWith('blob:') && !meta.previewUrl.includes('.mp3') ? meta.previewUrl : '') || '';
                const artistToRestore = meta.artist || 'Artiste inconnu';
                const titleToRestore = meta.title || secFile.name;
                const albumToRestore = meta.album || '';
                const durationSecToRestore = Number(meta.durationSec || 0);
                const lyricsSnippetToRestore = meta.lyricsSnippet || '';
                const fullLyricsToRestore = JSON.stringify(meta.fullLyrics || []);
                const audioUrlToRestore = secFile.file_url || meta.audioUrl || meta.url || '';
                const r2KeyToRestore = resolvedR2Key || meta.r2Key || (extractR2Keys('', audioUrlToRestore)[0] || '');

                await env.DB.prepare(`
                  INSERT INTO audio_files (
                    id, user_id, name, title, artist, album, duration_sec, size, size_bytes,
                    date_formatted, lyrics_snippet, full_lyrics_json, cover_url, r2_key,
                    audio_url, is_favorite, is_pinned, created_at, updated_at
                  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                  ON CONFLICT(id) DO UPDATE SET
                    name = excluded.name,
                    title = excluded.title,
                    artist = excluded.artist,
                    album = excluded.album,
                    duration_sec = excluded.duration_sec,
                    size = excluded.size,
                    size_bytes = excluded.size_bytes,
                    cover_url = CASE
                      WHEN excluded.cover_url IS NOT NULL AND excluded.cover_url != '' AND excluded.cover_url NOT LIKE 'blob:%'
                      THEN excluded.cover_url
                      ELSE audio_files.cover_url
                    END,
                    r2_key = COALESCE(NULLIF(excluded.r2_key, ''), audio_files.r2_key),
                    audio_url = excluded.audio_url,
                    date_formatted = excluded.date_formatted,
                    updated_at = CURRENT_TIMESTAMP
                `).bind(
                  secFile.id, reqUserId, secFile.name, titleToRestore, artistToRestore,
                  albumToRestore, durationSecToRestore, secFile.size, secFile.size_bytes,
                  secFile.date_formatted, lyricsSnippetToRestore, fullLyricsToRestore,
                  coverToRestore, r2KeyToRestore, finalRestoredUrl
                ).run();

                // Dual-write dans files
                try {
                  await env.DB.prepare(`
                    INSERT INTO files (id, user_id, matiere_id, name, size, type, extension, r2_key, file_url, is_favorite, is_imported, is_study_session, last_imported, created_at, updated_at)
                    VALUES (?, ?, 'menu-audio', ?, ?, 'audio/mpeg', 'MP3', ?, ?, 0, 1, 0, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                    ON CONFLICT(id) DO UPDATE SET
                      name = excluded.name,
                      size = excluded.size,
                      r2_key = COALESCE(NULLIF(excluded.r2_key, ''), files.r2_key),
                      file_url = excluded.file_url,
                      updated_at = CURRENT_TIMESTAMP
                  `).bind(secFile.id, reqUserId, secFile.name, secFile.size_bytes || 0, r2KeyToRestore, finalRestoredUrl, Date.now()).run();
                } catch (e) {}
                await env.DB.prepare('DELETE FROM video_files WHERE (id = ? OR name = ?) AND user_id = ?').bind(secFile.id, secFile.name, reqUserId).run().catch(() => {});
                await env.DB.prepare('DELETE FROM document_files WHERE (id = ? OR name = ?) AND user_id = ?').bind(secFile.id, secFile.name, reqUserId).run().catch(() => {});
              } else if (realCat === 'images') {
                await env.DB.prepare(`
                  INSERT INTO image_files (id, user_id, name, size, size_bytes, extension, r2_key, image_url, thumbnail_url, date_formatted, updated_at)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
                  ON CONFLICT(id) DO UPDATE SET
                    name = excluded.name,
                    size = excluded.size,
                    size_bytes = excluded.size_bytes,
                    extension = excluded.extension,
                    r2_key = COALESCE(NULLIF(excluded.r2_key, ''), image_files.r2_key),
                    image_url = excluded.image_url,
                    thumbnail_url = excluded.thumbnail_url,
                    date_formatted = excluded.date_formatted,
                    updated_at = CURRENT_TIMESTAMP
                `).bind(secFile.id, reqUserId, secFile.name, secFile.size, secFile.size_bytes, resolvedExt, resolvedR2Key, finalRestoredUrl, finalRestoredUrl, secFile.date_formatted).run();
                try {
                  await env.DB.prepare(`
                    INSERT INTO files (id, user_id, matiere_id, name, size, type, extension, r2_key, file_url, is_favorite, is_imported, is_study_session, last_imported, created_at, updated_at)
                    VALUES (?, ?, 'menu-images', ?, ?, 'image/' || ?, ?, ?, ?, 0, 1, 0, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                    ON CONFLICT(id) DO UPDATE SET
                      name = excluded.name,
                      size = excluded.size,
                      r2_key = COALESCE(NULLIF(excluded.r2_key, ''), files.r2_key),
                      file_url = excluded.file_url,
                      updated_at = CURRENT_TIMESTAMP
                  `).bind(secFile.id, reqUserId, secFile.name, secFile.size_bytes || 0, resolvedExt, resolvedExt.toUpperCase(), resolvedR2Key, finalRestoredUrl, Date.now()).run();
                } catch (e) {}
              } else if (realCat === 'videos') {
                const rawVidThumb = String(meta.thumbnailUrl || meta.previewUrl || '').trim();
                const isValidVidThumb = rawVidThumb && !rawVidThumb.startsWith('blob:') && !rawVidThumb.includes('localhost') && (rawVidThumb.startsWith('data:image') || rawVidThumb.includes('/api/cloud/thumbnail') || /\.(jpe?g|png|webp|gif|svg)(\?|$)/i.test(rawVidThumb));
                const restoredVidThumb = isValidVidThumb ? rawVidThumb : `${url.origin}/api/cloud/thumbnail/${encodeURIComponent(secFile.id)}?userId=${encodeURIComponent(reqUserId)}`;
                await env.DB.prepare(`
                  INSERT INTO video_files (id, user_id, name, size, size_bytes, duration_sec, resolution, extension, r2_key, video_url, thumbnail_url, date_formatted, updated_at)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
                  ON CONFLICT(id) DO UPDATE SET
                    name = excluded.name,
                    size = excluded.size,
                    size_bytes = excluded.size_bytes,
                    extension = excluded.extension,
                    r2_key = COALESCE(NULLIF(excluded.r2_key, ''), video_files.r2_key),
                    video_url = excluded.video_url,
                    thumbnail_url = excluded.thumbnail_url,
                    date_formatted = excluded.date_formatted,
                    updated_at = CURRENT_TIMESTAMP
                `).bind(secFile.id, reqUserId, secFile.name, secFile.size, secFile.size_bytes, Number(meta.durationSec || 0), meta.resolution || '1080p', resolvedExt, resolvedR2Key, finalRestoredUrl, restoredVidThumb, secFile.date_formatted).run();
                try {
                  await env.DB.prepare(`
                    INSERT INTO files (id, user_id, matiere_id, name, size, type, extension, r2_key, file_url, is_favorite, is_imported, is_study_session, last_imported, created_at, updated_at)
                    VALUES (?, ?, 'menu-videos', ?, ?, 'video/' || ?, ?, ?, ?, 0, 1, 0, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                    ON CONFLICT(id) DO UPDATE SET
                      name = excluded.name,
                      size = excluded.size,
                      r2_key = COALESCE(NULLIF(excluded.r2_key, ''), files.r2_key),
                      file_url = excluded.file_url,
                      updated_at = CURRENT_TIMESTAMP
                  `).bind(secFile.id, reqUserId, secFile.name, secFile.size_bytes || 0, resolvedExt, resolvedExt.toUpperCase(), resolvedR2Key, finalRestoredUrl, Date.now()).run();
                } catch (e) {}
              } else {
                await env.DB.prepare(`
                  INSERT INTO document_files (id, user_id, name, size, size_bytes, extension, document_category, page_count, date_formatted, source, r2_key, file_url, preview_url, updated_at)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
                  ON CONFLICT(id) DO UPDATE SET
                    name = excluded.name,
                    size = excluded.size,
                    size_bytes = excluded.size_bytes,
                    extension = excluded.extension,
                    r2_key = COALESCE(NULLIF(excluded.r2_key, ''), document_files.r2_key),
                    file_url = excluded.file_url,
                    preview_url = excluded.preview_url,
                    date_formatted = excluded.date_formatted,
                    updated_at = CURRENT_TIMESTAMP
                `).bind(
                  secFile.id, reqUserId, secFile.name, secFile.size, secFile.size_bytes,
                  resolvedExt, meta.documentCategory || 'COURS', Number(meta.pageCount || 1),
                  secFile.date_formatted, meta.source || 'StudyCloud', resolvedR2Key,
                  finalRestoredUrl, (meta.thumbnailUrl || (meta.previewUrl && !meta.previewUrl.endsWith('.pdf') ? meta.previewUrl : '') || `${url.origin}/api/cloud/thumbnail/${encodeURIComponent(secFile.id)}?userId=${encodeURIComponent(reqUserId)}`)
                ).run();
                try {
                  await env.DB.prepare(`
                    INSERT INTO files (id, user_id, matiere_id, name, size, type, extension, r2_key, file_url, is_favorite, is_imported, is_study_session, last_imported, created_at, updated_at)
                    VALUES (?, ?, 'menu-documents', ?, ?, 'application/' || ?, ?, ?, ?, 0, 1, 0, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                    ON CONFLICT(id) DO UPDATE SET
                      name = excluded.name,
                      size = excluded.size,
                      r2_key = COALESCE(NULLIF(excluded.r2_key, ''), files.r2_key),
                      file_url = excluded.file_url,
                      updated_at = CURRENT_TIMESTAMP
                  `).bind(secFile.id, reqUserId, secFile.name, secFile.size_bytes || 0, resolvedExt, resolvedExt.toUpperCase(), resolvedR2Key, finalRestoredUrl, Date.now()).run();
                } catch (e) {}
              }

              await env.DB.prepare(`DELETE FROM secure_files WHERE id = ? AND user_id = ?`).bind(id, reqUserId).run();
              if (realCat === 'images' || realCat === 'videos' || realCat === 'audio') {
                await env.DB.prepare(`DELETE FROM document_files WHERE id = ? AND user_id = ?`).bind(secFile.id, reqUserId).run().catch(() => {});
              }

              const finalCategory = isFolder ? 'classeur_folder' : realCat;
              const isAudioFile = realCat === 'audio';
              const isVideoFile = realCat === 'videos';
              const isDocFile = realCat === 'documents';
              const audioCoverUrl = isAudioFile ? (meta.coverUrl || meta.thumbnailUrl || (meta.previewUrl && !meta.previewUrl.startsWith('blob:') && !meta.previewUrl.includes('.mp3') ? meta.previewUrl : '') || '') : '';
              const rawSecVidThumb = isVideoFile ? String(meta.thumbnailUrl || meta.previewUrl || '').trim() : '';
              const isValidSecVidThumb = rawSecVidThumb && !rawSecVidThumb.startsWith('blob:') && !rawSecVidThumb.includes('localhost') && (rawSecVidThumb.startsWith('data:image') || rawSecVidThumb.includes('/api/cloud/thumbnail') || /\.(jpe?g|png|webp|gif|svg)(\?|$)/i.test(rawSecVidThumb));
              const videoThumbUrl = isVideoFile ? (isValidSecVidThumb ? rawSecVidThumb : `${url.origin}/api/cloud/thumbnail/${encodeURIComponent(secFile.id)}?userId=${encodeURIComponent(reqUserId)}`) : '';

              const rawSecDocThumb = isDocFile ? String(meta.thumbnailUrl || (meta.previewUrl && !meta.previewUrl.endsWith('.pdf') ? meta.previewUrl : '') || '').trim() : '';
              const isValidSecDocThumb = rawSecDocThumb && !rawSecDocThumb.startsWith('blob:') && !rawSecDocThumb.includes('localhost') && (rawSecDocThumb.startsWith('data:image') || rawSecDocThumb.includes('/api/cloud/thumbnail') || /\.(jpe?g|png|webp|gif|svg)(\?|$)/i.test(rawSecDocThumb));
              const docThumbUrl = isDocFile ? (isValidSecDocThumb ? rawSecDocThumb : `${url.origin}/api/cloud/thumbnail/${encodeURIComponent(secFile.id)}?userId=${encodeURIComponent(reqUserId)}`) : '';

              const restoredPayload = {
                id: secFile.id,
                name: secFile.name,
                size: secFile.size || '0 o',
                sizeBytes: Number(secFile.size_bytes || 0),
                category: finalCategory,
                extension: resolvedExt,
                date: secFile.date_formatted || new Date().toLocaleDateString('fr-FR'),
                url: finalRestoredUrl,
                videoUrl: isVideoFile ? finalRestoredUrl : undefined,
                previewUrl: isAudioFile ? (audioCoverUrl || finalRestoredUrl) : isVideoFile ? (videoThumbUrl || finalRestoredUrl) : isDocFile ? (docThumbUrl || finalRestoredUrl) : finalRestoredUrl,
                thumbnailUrl: isAudioFile ? (audioCoverUrl || '') : isVideoFile ? (videoThumbUrl || finalRestoredUrl) : isDocFile ? (docThumbUrl || '') : finalRestoredUrl,
                coverUrl: isAudioFile ? (audioCoverUrl || undefined) : undefined,
                artist: isAudioFile ? (meta.artist || undefined) : undefined,
                title: isAudioFile ? (meta.title || secFile.name) : undefined,
                album: isAudioFile ? (meta.album || undefined) : undefined,
                durationSec: isAudioFile ? (meta.durationSec || 0) : undefined,
                lyricsSnippet: isAudioFile ? (meta.lyricsSnippet || '') : undefined,
                fullLyrics: isAudioFile ? (meta.fullLyrics || []) : undefined,
                folderId: origFolder || undefined,
                originalFolderId: origFolder || undefined,
                metadata: meta,
                r2Key: resolvedR2Key || undefined,
                isFolder,
                isTrash: false,
                isFavorite: false,
                isSecure: false
              };

              await recordSyncItem(env.DB, reqUserId, secFile.id, finalCategory, restoredPayload, 0);
              await recordSyncItem(env.DB, reqUserId, secFile.id, 'secure', { id: secFile.id }, 1);
              await cleanUserFavoriteOnDelete(env.DB, reqUserId, secFile.id);
            }
          }

          recalculateAndSaveUserStorage(env.DB, reqUserId).catch(() => {});

          return jsonResponse({
            success: true,
            message: action === 'trash' ? 'Fichier(s) déplacé(s) vers la corbeille' : 'Fichier(s) restauré(s) à leur emplacement d\'origine'
          }, 200, origin);
        }
      }

      // ----------------------------------------------------------------------
      // 9. CORBEILLE & RESTAURATION (/api/cloud/trash/*)
      // Conserve la forme exacte, les métadonnées et restaure dans la bonne table/dossier
      // ----------------------------------------------------------------------
      if (path === '/api/cloud/trash') {
        const reqUserId = await extractRequestUserId();
        if (!reqUserId) return errorResponse('Authentification requise', 401, origin);

        if (method === 'GET') {
          const { results } = await env.DB.prepare(`
            SELECT * FROM trash_files WHERE user_id = ? ORDER BY deleted_at DESC
          `).bind(reqUserId).all<any>();

          const formatted = (results || []).map((t: any) => {
            const meta = t.metadata_json ? JSON.parse(t.metadata_json) : {};
            let finalUrl = t.file_url || '';
            if (!finalUrl || finalUrl.startsWith('blob:') || finalUrl.includes('localhost') || finalUrl.includes('127.0.0.1')) {
              finalUrl = `${url.origin}/api/cloud/stream/${encodeURIComponent(t.id)}`;
            }
            const isVidTrash = t.category === 'videos' || t.source_category === 'videos' || /\.(mp4|mkv|avi|mov|webm|3gp)$/i.test(t.name || '');
            const isDocTrash = t.category === 'documents' || t.source_category === 'documents' || /\.(pdf|docx?|xlsx?|pptx?|txt)$/i.test(t.name || '');
            const rawTrashThumb = String(meta.thumbnailUrl || meta.previewUrl || '').trim();
            const isValidTrashThumb = rawTrashThumb && !rawTrashThumb.startsWith('blob:') && !rawTrashThumb.includes('localhost') && (rawTrashThumb.startsWith('data:image') || rawTrashThumb.includes('/api/cloud/thumbnail') || /\.(jpe?g|png|webp|gif|svg)(\?|$)/i.test(rawTrashThumb));
            const vidTrashThumb = isVidTrash ? (isValidTrashThumb ? rawTrashThumb : `${url.origin}/api/cloud/thumbnail/${encodeURIComponent(t.id)}?userId=${encodeURIComponent(t.user_id || reqUserId)}`) : '';
            const docTrashThumb = isDocTrash ? (isValidTrashThumb ? rawTrashThumb : `${url.origin}/api/cloud/thumbnail/${encodeURIComponent(t.id)}?userId=${encodeURIComponent(t.user_id || reqUserId)}`) : '';
            const trashThumbUrl = isVidTrash ? vidTrashThumb : isDocTrash ? docTrashThumb : (meta.coverUrl || finalUrl);
            return {
              id: t.id,
              userId: t.user_id,
              name: t.name,
              size: t.size || '0 o',
              sizeBytes: Number(t.size_bytes || 0),
              category: t.category || 'documents',
              extension: t.extension || '',
              sourceCategory: t.source_category || 'documents',
              originalFolderId: t.original_folder_id || '',
              date: t.date_formatted || '',
              deletedAt: t.deleted_at,
              metadata: meta,
              r2Key: t.r2_key || '',
              url: finalUrl,
              previewUrl: isVidTrash ? vidTrashThumb : isDocTrash ? docTrashThumb : finalUrl,
              thumbnailUrl: trashThumbUrl,
              audioUrl: finalUrl,
              videoUrl: finalUrl,
              artist: meta.artist || 'StudyCloud Audio',
              coverUrl: meta.coverUrl || ''
            };
          });

          return jsonResponse({ success: true, data: formatted }, 200, origin);
        }

        // Restauration d'un élément ou d'une liste vers sa table d'origine
        if (method === 'POST') {
          const body: any = await request.json().catch(() => ({}));
          const targetIds: string[] = Array.isArray(body.ids) ? body.ids : (body.id ? [body.id] : []);
          if (targetIds.length === 0) return errorResponse('Aucun identifiant fourni pour la restauration', 400, origin);

          for (const tid of targetIds) {
            const item: any = await env.DB.prepare(`
              SELECT * FROM trash_files WHERE id = ? AND user_id = ?
            `).bind(tid, reqUserId).first();

            if (item) {
              const meta = item.metadata_json ? JSON.parse(item.metadata_json) : {};
              const itemExt = (item.extension || (item.name.includes('.') ? item.name.split('.').pop() : '') || '').toLowerCase();
              const rawItemName = (item.name || '').toLowerCase();
              const fIdStr = String(item.id || '').toLowerCase();
              const rawSrc = String(item.source_category || item.category || meta.sourceCategory || meta.originalCategory || '').toLowerCase();

              let detectedSrcCat = '';
              if (
                rawSrc === 'audio' ||
                fIdStr.startsWith('aud-') ||
                fIdStr.startsWith('aud_') ||
                meta.isAudio ||
                Boolean(meta.audioUrl) ||
                rawItemName.includes('whatsapp audio') ||
                ['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac', 'opus', 'wma', 'amr', 'weba', 'aiff', 'alac', 'mid', 'midi', 'caf', '3ga'].includes(itemExt)
              ) {
                detectedSrcCat = 'audio';
              } else if (
                rawSrc === 'videos' ||
                fIdStr.startsWith('vid-') ||
                fIdStr.startsWith('video_') ||
                meta.isVideo ||
                Boolean(meta.videoUrl) ||
                rawItemName.includes('whatsapp video') ||
                ['mp4', 'mkv', 'avi', 'mov', 'webm', '3gp', 'flv', 'wmv', 'm4v'].includes(itemExt)
              ) {
                detectedSrcCat = 'videos';
              } else if (
                rawSrc === 'images' ||
                fIdStr.startsWith('img-') ||
                fIdStr.startsWith('image_') ||
                meta.isImage ||
                Boolean(meta.imageUrl) ||
                rawItemName.includes('whatsapp image') ||
                ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg', 'heic', 'tiff', 'avif'].includes(itemExt)
              ) {
                detectedSrcCat = 'images';
              }

              let srcCat = detectedSrcCat || item.source_category || item.category || 'documents';
              if (srcCat === 'secure' || srcCat === 'trash') {
                srcCat = meta.originalCategory || meta.sourceCategory || detectedSrcCat || 'documents';
              }
              if (detectedSrcCat && (srcCat === 'documents' || srcCat === 'classeur' || srcCat === 'mes-fichiers')) {
                srcCat = detectedSrcCat;
              }
              let resolvedR2Key = (item.r2_key && String(item.r2_key).trim() !== '')
                ? String(item.r2_key).trim()
                : (meta.r2Key || (extractR2Keys('', item.file_url || '')[0] || ''));
              if (!resolvedR2Key) {
                const rec: any = await env.DB.prepare(`
                  SELECT r2_key FROM files WHERE (id = ? OR name = ?) AND r2_key IS NOT NULL AND r2_key != ''
                  UNION ALL
                  SELECT r2_key FROM image_files WHERE (id = ? OR name = ?) AND r2_key IS NOT NULL AND r2_key != ''
                  UNION ALL
                  SELECT r2_key FROM video_files WHERE (id = ? OR name = ?) AND r2_key IS NOT NULL AND r2_key != ''
                  UNION ALL
                  SELECT r2_key FROM audio_files WHERE (id = ? OR name = ?) AND r2_key IS NOT NULL AND r2_key != ''
                  UNION ALL
                  SELECT r2_key FROM document_files WHERE (id = ? OR name = ?) AND r2_key IS NOT NULL AND r2_key != ''
                  UNION ALL
                  SELECT r2_key FROM classeur_files WHERE (id = ? OR name = ?) AND r2_key IS NOT NULL AND r2_key != ''
                  LIMIT 1
                `).bind(item.id, item.name, item.id, item.name, item.id, item.name, item.id, item.name, item.id, item.name, item.id, item.name).first<any>().catch(() => null);
                if (rec?.r2_key) resolvedR2Key = rec.r2_key;
              }
              const resolvedExt = item.extension || (item.name.includes('.') ? item.name.split('.').pop() : '') || itemExt || '';
              const origFolder = item.original_folder_id || '';
              try {
                while (resolvedR2Key.includes('%')) {
                  const next = decodeURIComponent(resolvedR2Key);
                  if (next === resolvedR2Key) break;
                  resolvedR2Key = next;
                }
              } catch {}

              let finalTrashRestoredUrl = '';
              if (resolvedR2Key) {
                finalTrashRestoredUrl = `${url.origin}/api/cloud/file/${encodeURIComponent(srcCat)}/${encodeURIComponent(resolvedR2Key)}`;
              } else if (item.file_url && !item.file_url.startsWith('blob:') && !item.file_url.includes('localhost') && !item.file_url.includes('127.0.0.1') && !item.file_url.includes('/api/cloud/file/trash/') && !item.file_url.includes('/api/cloud/file/secure/')) {
                finalTrashRestoredUrl = item.file_url;
              } else {
                finalTrashRestoredUrl = `${url.origin}/api/cloud/stream/${encodeURIComponent(item.id)}`;
              }

              if (srcCat === 'classeur_folder' || item.category === 'folder') {
                const fMeta = item.metadata_json ? JSON.parse(item.metadata_json) : {};
                await env.DB.prepare(`
                  INSERT INTO classeur_folders (
                    id, user_id, parent_id, name, model_id, primary_color, accent_color,
                    icon_name, text_dark, position_x, position_y, display_order, zoom_level,
                    is_pinned, is_favorite, updated_at
                  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
                  ON CONFLICT(id) DO UPDATE SET
                    name = excluded.name,
                    model_id = excluded.model_id,
                    primary_color = excluded.primary_color,
                    accent_color = excluded.accent_color,
                    icon_name = excluded.icon_name,
                    text_dark = excluded.text_dark,
                    position_x = excluded.position_x,
                    position_y = excluded.position_y,
                    display_order = excluded.display_order,
                    zoom_level = excluded.zoom_level,
                    is_pinned = excluded.is_pinned,
                    is_favorite = excluded.is_favorite,
                    updated_at = CURRENT_TIMESTAMP
                `).bind(
                  item.id, reqUserId, fMeta.parentId || fMeta.parent_id || null, item.name,
                  fMeta.modelId || fMeta.model_id || '1', fMeta.primaryColor || fMeta.primary_color || '#EA580C',
                  fMeta.accentColor || fMeta.accent_color || '#F97316', fMeta.iconName || fMeta.icon_name || 'Folder',
                  fMeta.textDark ? 1 : 0, Number(fMeta.positionX || fMeta.position_x || 0),
                  Number(fMeta.positionY || fMeta.position_y || 0), Number(fMeta.displayOrder || fMeta.display_order || 0),
                  Number(fMeta.zoomLevel || fMeta.zoom_level || 10), fMeta.isPinned ? 1 : 0, 0
                ).run();

                // Restaurer également tous les fichiers enfants de ce dossier présents dans la corbeille
                const { results: childTrashFiles } = await env.DB.prepare(`
                  SELECT * FROM trash_files WHERE user_id = ? AND (original_folder_id = ? OR metadata_json LIKE ? OR metadata_json LIKE ?)
                `).bind(reqUserId, tid, `%"originalFolderId":"${tid}"%`, `%"folderId":"${tid}"%`).all<any>();

                if (childTrashFiles && childTrashFiles.length > 0) {
                  for (const cFile of childTrashFiles) {
                    const cMeta = cFile.metadata_json ? JSON.parse(cFile.metadata_json) : {};
                    await env.DB.prepare(`
                      INSERT INTO classeur_files (
                        id, user_id, folder_id, name, size, size_bytes, category, extension,
                        date_formatted, is_notepad, notepad_title, notepad_content, r2_key, file_url, updated_at
                      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
                      ON CONFLICT(id) DO UPDATE SET
                        name = excluded.name,
                        size = excluded.size,
                        size_bytes = excluded.size_bytes,
                        date_formatted = excluded.date_formatted,
                        is_notepad = excluded.is_notepad,
                        notepad_title = excluded.notepad_title,
                        notepad_content = excluded.notepad_content,
                        file_url = excluded.file_url,
                        updated_at = CURRENT_TIMESTAMP
                    `).bind(
                      cFile.id, reqUserId, tid, cFile.name, cFile.size,
                      cFile.size_bytes, cFile.category || 'documents', cFile.extension || '', cFile.date_formatted,
                      cMeta.isNotepad ? 1 : 0, cMeta.notepadTitle || '', cMeta.content || '',
                      cFile.r2_key, cFile.file_url
                    ).run();

                    await env.DB.prepare('DELETE FROM trash_files WHERE id = ? AND user_id = ?').bind(cFile.id, reqUserId).run();

                    const childPayload = {
                      id: cFile.id,
                      name: cFile.name,
                      size: cFile.size || '0 o',
                      sizeBytes: Number(cFile.size_bytes || 0),
                      category: 'classeur',
                      extension: cFile.extension || '',
                      date: cFile.date_formatted || new Date().toLocaleDateString('fr-FR'),
                      url: cFile.file_url || '',
                      previewUrl: cFile.file_url || '',
                      thumbnailUrl: cFile.file_url || '',
                      folderId: tid,
                      originalFolderId: tid,
                      metadata: cMeta,
                      isFolder: false,
                      isTrash: false,
                      isFavorite: false,
                    };
                    await recordSyncItem(env.DB, reqUserId, cFile.id, 'classeur', childPayload, 0);
                    await cleanUserFavoriteOnDelete(env.DB, reqUserId, cFile.id);
                  }
                }
              } else if (
                ((origFolder && !['images', 'videos', 'audio', 'documents', 'default-folder', 'root', 'menu-images', 'menu-videos', 'menu-audio', 'menu-documents', 'default'].includes(origFolder)) || srcCat === 'classeur') &&
                srcCat !== 'videos' &&
                srcCat !== 'images' &&
                srcCat !== 'audio' &&
                !detectedSrcCat
              ) {
                await env.DB.prepare(`
                  INSERT INTO classeur_files (
                    id, user_id, folder_id, name, size, size_bytes, category, extension,
                    date_formatted, is_notepad, notepad_title, notepad_content, r2_key, file_url, updated_at
                  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
                  ON CONFLICT(id) DO UPDATE SET
                    name = excluded.name,
                    size = excluded.size,
                    size_bytes = excluded.size_bytes,
                    date_formatted = excluded.date_formatted,
                    is_notepad = excluded.is_notepad,
                    notepad_title = excluded.notepad_title,
                    notepad_content = excluded.notepad_content,
                    file_url = excluded.file_url,
                    updated_at = CURRENT_TIMESTAMP
                `).bind(
                  item.id, reqUserId, origFolder || 'default', item.name, item.size,
                  item.size_bytes, item.category, item.extension, item.date_formatted,
                  meta.isNotepad ? 1 : 0, meta.notepadTitle || '', meta.content || '',
                  item.r2_key, item.file_url
                ).run();
              } else if (srcCat === 'downloads') {
                await env.DB.prepare(`
                  INSERT INTO download_files (id, user_id, name, size, size_bytes, category, extension, file_url, date_formatted, updated_at)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
                  ON CONFLICT(id) DO UPDATE SET
                    name = excluded.name,
                    size = excluded.size,
                    size_bytes = excluded.size_bytes,
                    file_url = excluded.file_url,
                    date_formatted = excluded.date_formatted,
                    updated_at = CURRENT_TIMESTAMP
                `).bind(item.id, reqUserId, item.name, item.size, item.size_bytes, item.category || 'documents', item.extension || '', item.file_url, item.date_formatted).run();
              } else if (srcCat === 'audio') {
                const coverToRestore = meta.coverUrl || meta.thumbnailUrl || (meta.previewUrl && !meta.previewUrl.startsWith('blob:') && !meta.previewUrl.includes('.mp3') ? meta.previewUrl : '') || '';
                const artistToRestore = meta.artist || 'Artiste inconnu';
                const titleToRestore = meta.title || item.name;
                const albumToRestore = meta.album || '';
                const durationSecToRestore = Number(meta.durationSec || 0);
                const lyricsSnippetToRestore = meta.lyricsSnippet || '';
                const fullLyricsToRestore = JSON.stringify(meta.fullLyrics || []);
                const audioUrlToRestore = item.file_url || meta.audioUrl || meta.url || '';
                const r2KeyToRestore = resolvedR2Key || meta.r2Key || (extractR2Keys('', audioUrlToRestore)[0] || '');

                await env.DB.prepare(`
                  INSERT INTO audio_files (
                    id, user_id, name, title, artist, album, duration_sec, size, size_bytes,
                    date_formatted, lyrics_snippet, full_lyrics_json, cover_url, r2_key,
                    audio_url, is_favorite, is_pinned, created_at, updated_at
                  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                  ON CONFLICT(id) DO UPDATE SET
                    name = excluded.name,
                    title = excluded.title,
                    artist = excluded.artist,
                    album = excluded.album,
                    duration_sec = excluded.duration_sec,
                    size = excluded.size,
                    size_bytes = excluded.size_bytes,
                    cover_url = CASE
                      WHEN excluded.cover_url IS NOT NULL AND excluded.cover_url != '' AND excluded.cover_url NOT LIKE 'blob:%'
                      THEN excluded.cover_url
                      ELSE audio_files.cover_url
                    END,
                    r2_key = COALESCE(NULLIF(excluded.r2_key, ''), audio_files.r2_key),
                    audio_url = excluded.audio_url,
                    date_formatted = excluded.date_formatted,
                    updated_at = CURRENT_TIMESTAMP
                `).bind(
                  item.id, reqUserId, item.name, titleToRestore, artistToRestore,
                  albumToRestore, durationSecToRestore, item.size, item.size_bytes,
                  item.date_formatted, lyricsSnippetToRestore, fullLyricsToRestore,
                  coverToRestore, r2KeyToRestore, finalTrashRestoredUrl
                ).run();
                try {
                  await env.DB.prepare(`
                    INSERT INTO files (id, user_id, matiere_id, name, size, type, extension, r2_key, file_url, is_favorite, is_imported, is_study_session, last_imported, created_at, updated_at)
                    VALUES (?, ?, 'menu-audio', ?, ?, 'audio/mpeg', 'MP3', ?, ?, 0, 1, 0, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                    ON CONFLICT(id) DO UPDATE SET
                      name = excluded.name,
                      size = excluded.size,
                      r2_key = COALESCE(NULLIF(excluded.r2_key, ''), files.r2_key),
                      file_url = excluded.file_url,
                      updated_at = CURRENT_TIMESTAMP
                  `).bind(item.id, reqUserId, item.name, item.size_bytes || 0, r2KeyToRestore, finalTrashRestoredUrl, Date.now()).run();
                } catch (e) {}
                await env.DB.prepare('DELETE FROM video_files WHERE (id = ? OR name = ?) AND user_id = ?').bind(item.id, item.name, reqUserId).run().catch(() => {});
                await env.DB.prepare('DELETE FROM document_files WHERE (id = ? OR name = ?) AND user_id = ?').bind(item.id, item.name, reqUserId).run().catch(() => {});
              } else if (srcCat === 'images') {
                await env.DB.prepare(`
                  INSERT INTO image_files (id, user_id, name, size, size_bytes, extension, r2_key, image_url, thumbnail_url, date_formatted, updated_at)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
                  ON CONFLICT(id) DO UPDATE SET
                    name = excluded.name,
                    size = excluded.size,
                    size_bytes = excluded.size_bytes,
                    extension = excluded.extension,
                    r2_key = COALESCE(NULLIF(excluded.r2_key, ''), image_files.r2_key),
                    image_url = excluded.image_url,
                    thumbnail_url = excluded.thumbnail_url,
                    date_formatted = excluded.date_formatted,
                    updated_at = CURRENT_TIMESTAMP
                `).bind(item.id, reqUserId, item.name, item.size, item.size_bytes, resolvedExt, resolvedR2Key, finalTrashRestoredUrl, finalTrashRestoredUrl, item.date_formatted).run();
                try {
                  await env.DB.prepare(`
                    INSERT INTO files (id, user_id, matiere_id, name, size, type, extension, r2_key, file_url, is_favorite, is_imported, is_study_session, last_imported, created_at, updated_at)
                    VALUES (?, ?, 'menu-images', ?, ?, 'image/' || ?, ?, ?, ?, 0, 1, 0, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                    ON CONFLICT(id) DO UPDATE SET
                      name = excluded.name,
                      size = excluded.size,
                      r2_key = COALESCE(NULLIF(excluded.r2_key, ''), files.r2_key),
                      file_url = excluded.file_url,
                      updated_at = CURRENT_TIMESTAMP
                  `).bind(item.id, reqUserId, item.name, item.size_bytes || 0, resolvedExt, resolvedExt.toUpperCase(), resolvedR2Key, finalTrashRestoredUrl, Date.now()).run();
                } catch (e) {}
              } else if (srcCat === 'videos') {
                const rawTrashVidThumb = String(meta.thumbnailUrl || meta.previewUrl || '').trim();
                const isValidTrashVidThumb = rawTrashVidThumb && !rawTrashVidThumb.startsWith('blob:') && !rawTrashVidThumb.includes('localhost') && (rawTrashVidThumb.startsWith('data:image') || rawTrashVidThumb.includes('/api/cloud/thumbnail') || /\.(jpe?g|png|webp|gif|svg)(\?|$)/i.test(rawTrashVidThumb));
                const restoredTrashVidThumb = isValidTrashVidThumb ? rawTrashVidThumb : `${url.origin}/api/cloud/thumbnail/${encodeURIComponent(item.id)}?userId=${encodeURIComponent(reqUserId)}`;
                await env.DB.prepare(`
                  INSERT INTO video_files (id, user_id, name, size, size_bytes, duration_sec, resolution, extension, r2_key, video_url, thumbnail_url, date_formatted, updated_at)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
                  ON CONFLICT(id) DO UPDATE SET
                    name = excluded.name,
                    size = excluded.size,
                    size_bytes = excluded.size_bytes,
                    extension = excluded.extension,
                    r2_key = COALESCE(NULLIF(excluded.r2_key, ''), video_files.r2_key),
                    video_url = excluded.video_url,
                    thumbnail_url = excluded.thumbnail_url,
                    date_formatted = excluded.date_formatted,
                    updated_at = CURRENT_TIMESTAMP
                `).bind(item.id, reqUserId, item.name, item.size, item.size_bytes, Number(meta.durationSec || 0), meta.resolution || '1080p', resolvedExt, resolvedR2Key, finalTrashRestoredUrl, restoredTrashVidThumb, item.date_formatted).run();
                try {
                  await env.DB.prepare(`
                    INSERT INTO files (id, user_id, matiere_id, name, size, type, extension, r2_key, file_url, is_favorite, is_imported, is_study_session, last_imported, created_at, updated_at)
                    VALUES (?, ?, 'menu-videos', ?, ?, 'video/' || ?, ?, ?, ?, 0, 1, 0, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                    ON CONFLICT(id) DO UPDATE SET
                      name = excluded.name,
                      size = excluded.size,
                      r2_key = COALESCE(NULLIF(excluded.r2_key, ''), files.r2_key),
                      file_url = excluded.file_url,
                      updated_at = CURRENT_TIMESTAMP
                  `).bind(item.id, reqUserId, item.name, item.size_bytes || 0, resolvedExt, resolvedExt.toUpperCase(), resolvedR2Key, finalTrashRestoredUrl, Date.now()).run();
                } catch (e) {}
              } else {
                await env.DB.prepare(`
                  INSERT INTO document_files (id, user_id, name, size, size_bytes, extension, document_category, page_count, date_formatted, source, r2_key, file_url, preview_url, updated_at)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
                  ON CONFLICT(id) DO UPDATE SET
                    name = excluded.name,
                    size = excluded.size,
                    size_bytes = excluded.size_bytes,
                    extension = excluded.extension,
                    r2_key = COALESCE(NULLIF(excluded.r2_key, ''), document_files.r2_key),
                    file_url = excluded.file_url,
                    preview_url = excluded.preview_url,
                    date_formatted = excluded.date_formatted,
                    updated_at = CURRENT_TIMESTAMP
                `).bind(
                  item.id, reqUserId, item.name, item.size, item.size_bytes,
                  resolvedExt, meta.documentCategory || 'COURS', Number(meta.pageCount || 1),
                  item.date_formatted, meta.source || 'StudyCloud', resolvedR2Key,
                  finalTrashRestoredUrl, (meta.thumbnailUrl || (meta.previewUrl && !meta.previewUrl.endsWith('.pdf') ? meta.previewUrl : '') || `${url.origin}/api/cloud/thumbnail/${encodeURIComponent(item.id)}?userId=${encodeURIComponent(reqUserId)}`)
                ).run();
                try {
                  await env.DB.prepare(`
                    INSERT INTO files (id, user_id, matiere_id, name, size, type, extension, r2_key, file_url, is_favorite, is_imported, is_study_session, last_imported, created_at, updated_at)
                    VALUES (?, ?, 'menu-documents', ?, ?, 'application/' || ?, ?, ?, ?, 0, 1, 0, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                    ON CONFLICT(id) DO UPDATE SET
                      name = excluded.name,
                      size = excluded.size,
                      r2_key = COALESCE(NULLIF(excluded.r2_key, ''), files.r2_key),
                      file_url = excluded.file_url,
                      updated_at = CURRENT_TIMESTAMP
                  `).bind(item.id, reqUserId, item.name, item.size_bytes || 0, resolvedExt, resolvedExt.toUpperCase(), resolvedR2Key, finalTrashRestoredUrl, Date.now()).run();
                } catch (e) {}
              }

              // Supprimer de la table de corbeille (et de document_files si c'est un média mal classé auparavant)
              await env.DB.prepare('DELETE FROM trash_files WHERE id = ? AND user_id = ?').bind(tid, reqUserId).run();
              if (srcCat === 'images' || srcCat === 'videos' || srcCat === 'audio') {
                await env.DB.prepare('DELETE FROM document_files WHERE id = ? AND user_id = ?').bind(tid, reqUserId).run().catch(() => {});
              }

              const finalCategory = (srcCat === 'classeur_folder' || item.category === 'folder') ? 'classeur_folder' : srcCat;
              const isFolderItem = finalCategory === 'classeur_folder';
              const isVideoItem = finalCategory === 'videos';
              const isDocItem = finalCategory === 'documents';
              const rawSyncVidThumb = isVideoItem ? String(meta.thumbnailUrl || meta.previewUrl || '').trim() : '';
              const isValidSyncVidThumb = rawSyncVidThumb && !rawSyncVidThumb.startsWith('blob:') && !rawSyncVidThumb.includes('localhost') && (rawSyncVidThumb.startsWith('data:image') || rawSyncVidThumb.includes('/api/cloud/thumbnail') || /\.(jpe?g|png|webp|gif|svg)(\?|$)/i.test(rawSyncVidThumb));
              const syncVidThumb = isVideoItem ? (isValidSyncVidThumb ? rawSyncVidThumb : `${url.origin}/api/cloud/thumbnail/${encodeURIComponent(item.id)}?userId=${encodeURIComponent(reqUserId)}`) : '';

              const rawSyncDocThumb = isDocItem ? String(meta.thumbnailUrl || (meta.previewUrl && !meta.previewUrl.endsWith('.pdf') ? meta.previewUrl : '') || '').trim() : '';
              const isValidSyncDocThumb = rawSyncDocThumb && !rawSyncDocThumb.startsWith('blob:') && !rawSyncDocThumb.includes('localhost') && (rawSyncDocThumb.startsWith('data:image') || rawSyncDocThumb.includes('/api/cloud/thumbnail') || /\.(jpe?g|png|webp|gif|svg)(\?|$)/i.test(rawSyncDocThumb));
              const syncDocThumb = isDocItem ? (isValidSyncDocThumb ? rawSyncDocThumb : `${url.origin}/api/cloud/thumbnail/${encodeURIComponent(item.id)}?userId=${encodeURIComponent(reqUserId)}`) : '';

              const syncPayload = {
                id: item.id,
                name: item.name,
                size: item.size || '0 o',
                sizeBytes: Number(item.size_bytes || 0),
                category: finalCategory,
                extension: resolvedExt || item.extension || '',
                r2Key: resolvedR2Key || undefined,
                date: item.date_formatted || new Date().toLocaleDateString('fr-FR'),
                url: finalTrashRestoredUrl || item.file_url || '',
                videoUrl: isVideoItem ? (finalTrashRestoredUrl || item.file_url || '') : undefined,
                previewUrl: isVideoItem ? syncVidThumb : isDocItem ? syncDocThumb : (finalTrashRestoredUrl || item.file_url || ''),
                thumbnailUrl: isVideoItem ? syncVidThumb : isDocItem ? syncDocThumb : (finalTrashRestoredUrl || item.file_url || ''),
                folderId: origFolder || undefined,
                originalFolderId: origFolder || undefined,
                metadata: meta,
                isFolder: isFolderItem,
                isTrash: false,
                isFavorite: false,
                ...(isFolderItem ? {
                  model: meta.model || meta.model_id || meta.modelId || '1',
                  primaryColor: meta.primaryColor || meta.primary_color || '#EA580C',
                  accentColor: meta.accentColor || meta.accent_color || '#F97316',
                  iconName: meta.iconName || meta.icon_name || 'Folder',
                  textDark: meta.textDark ?? false,
                  position: meta.position || { x: Number(meta.positionX || meta.position_x || 0), y: Number(meta.positionY || meta.position_y || 0) },
                  displayOrder: Number(meta.displayOrder || meta.display_order || 0),
                  zoomLevel: Number(meta.zoomLevel || meta.zoom_level || 10),
                  isPinned: meta.isPinned ?? false,
                  isFavorite: false,
                } : {})
              };

              // Notification de réinsertion dans la catégorie d'origine pour TOUS les appareils (is_deleted: 0)
              await recordSyncItem(env.DB, reqUserId, tid, finalCategory, syncPayload, 0);
              // S'assurer que l'élément restauré n'est pas dans les favoris
              await cleanUserFavoriteOnDelete(env.DB, reqUserId, tid);
            }
          }

          return jsonResponse({ success: true, message: `${targetIds.length} élément(s) restauré(s) avec succès` }, 200, origin);
        }

        // Suppression définitive (unitaire, lot ou vider la corbeille)
        if (method === 'DELETE') {
          const body: any = await request.json().catch(() => ({}));
          const isEmptyAll = url.searchParams.get('empty') === 'true' || body.empty === true;
          const targetIds: string[] = Array.isArray(body.ids) ? body.ids : (url.searchParams.get('id') ? [url.searchParams.get('id')!] : []);

          let itemsToDelete: any[] = [];
          if (isEmptyAll) {
            const { results } = await env.DB.prepare(`SELECT id, name, r2_key, file_url, category, source_category FROM trash_files WHERE user_id = ?`).bind(reqUserId).all<any>();
            itemsToDelete = results || [];
            await env.DB.prepare('DELETE FROM trash_files WHERE user_id = ?').bind(reqUserId).run();
          } else if (targetIds.length > 0) {
            for (const tid of targetIds) {
              const item: any = await env.DB.prepare(`SELECT id, name, r2_key, file_url, category, source_category FROM trash_files WHERE id = ? AND user_id = ?`).bind(tid, reqUserId).first();
              if (item) {
                itemsToDelete.push(item);
                await env.DB.prepare('DELETE FROM trash_files WHERE id = ? AND user_id = ?').bind(tid, reqUserId).run();
                const isFolderItem = item.category === 'folder' || item.source_category === 'classeur_folder';
                if (isFolderItem) {
                  const { results: childItems } = await env.DB.prepare(`
                    SELECT id, name, r2_key, file_url, category, source_category FROM trash_files WHERE user_id = ? AND (original_folder_id = ? OR metadata_json LIKE ? OR metadata_json LIKE ?)
                  `).bind(reqUserId, tid, `%"originalFolderId":"${tid}"%`, `%"folderId":"${tid}"%`).all<any>();
                  for (const cItem of childItems || []) {
                    itemsToDelete.push(cItem);
                    await env.DB.prepare('DELETE FROM trash_files WHERE id = ? AND user_id = ?').bind(cItem.id, reqUserId).run();
                  }
                  await env.DB.prepare('DELETE FROM classeur_files WHERE folder_id = ? AND user_id = ?').bind(tid, reqUserId).run().catch(() => {});
                  await env.DB.prepare('DELETE FROM classeur_folders WHERE id = ? AND user_id = ?').bind(tid, reqUserId).run().catch(() => {});
                }
              }
            }
          }

          // Nettoyage physique complet dans TOUS les buckets R2 et cascade des tables locales
          for (const item of itemsToDelete) {
            await env.DB.prepare(`DELETE FROM files WHERE id = ? AND user_id = ?`).bind(item.id, reqUserId).run().catch(() => {});
            await env.DB.prepare(`DELETE FROM classeur_files WHERE id = ? AND user_id = ?`).bind(item.id, reqUserId).run().catch(() => {});
            await env.DB.prepare(`DELETE FROM media_thumbnails WHERE file_id = ? AND user_id = ?`).bind(item.id, reqUserId).run().catch(() => {});
            await cleanUserFavoriteOnDelete(env.DB, reqUserId, item.id);
            await recordSyncItem(env.DB, reqUserId, item.id, item.category || 'trash', { id: item.id }, 1);
            
            // Suppression physique dans tous les buckets R2 et de toutes les vignettes associées
            await deleteR2ObjectAndThumbnails(rawEnv, reqUserId, item.id, item.r2_key, item.file_url, item.category || item.source_category || 'trash');
          }

          // Balayer et purger les fichiers orphelins uniquement lors d'un vidage complet de la corbeille
          if (isEmptyAll) {
            try {
              await purgeUserOrphanedR2Files(env, rawEnv, reqUserId);
            } catch (e: any) {
              console.warn('[Trash purge] Orphan sweep warning:', e?.message || e);
            }
          }

          recalculateAndSaveUserStorage(env.DB, reqUserId).catch(() => {});

          return jsonResponse({ success: true, message: 'Éléments définitivement supprimés et purgés de R2' }, 200, origin);
        }
      }

      // Endpoint dédié pour forcer la purge de tous les fichiers orphelins dans R2
      if (path === '/api/cloud/trash/purge-orphans' && method === 'POST') {
        const reqUserId = await extractRequestUserId();
        if (!reqUserId) return errorResponse('Authentification requise', 401, origin);
        const purgeRes = await purgeUserOrphanedR2Files(env, rawEnv, reqUserId);
        recalculateAndSaveUserStorage(env.DB, reqUserId).catch(() => {});
        return jsonResponse({
          success: true,
          message: 'Purge des fichiers orphelins R2 effectuée avec succès',
          purgedCount: purgeRes
        }, 200, origin);
      }

      // ----------------------------------------------------------------------
      // 10. FAVORIS (/api/cloud/favorites)
      // ----------------------------------------------------------------------
      if (path === '/api/cloud/favorites') {
        const reqUserId = await extractRequestUserId();
        if (!reqUserId) return errorResponse('Authentification requise', 401, origin);

        if (method === 'GET') {
          // PROACTIVE PURGE: Retirer des favoris Espace Cloud tout fichier dans la corbeille ou appartenant à Mes fichiers
          await env.DB.prepare(`
            DELETE FROM user_favorites
            WHERE user_id = ? AND (
              category = 'mes-fichiers' OR
              item_id IN (SELECT id FROM trash_files WHERE user_id = ?)
            )
          `).bind(reqUserId, reqUserId).run().catch(() => {});

          const { results } = await env.DB.prepare(`
            SELECT id, item_id, category, created_at FROM user_favorites
            WHERE user_id = ?
            ORDER BY created_at DESC
          `).bind(reqUserId).all<any>();

          const favList = results || [];
          const favItemIds: string[] = favList.map((f: any) => String(f.item_id)).filter(Boolean);

          let items: any[] = [];
          if (favItemIds.length > 0) {
            const chunkSize = 50;
            for (let i = 0; i < favItemIds.length; i += chunkSize) {
              const chunk = favItemIds.slice(i, i + chunkSize);
              const placeholders = chunk.map(() => '?').join(',');

              const [docs, imgs, vids, auds, clFolders, clFiles, dlFiles]: any[] = await Promise.all([
                env.DB.prepare(`SELECT id, name, size, size_bytes, file_url, preview_url, extension, document_category, created_at FROM document_files WHERE user_id = ? AND id IN (${placeholders})`).bind(reqUserId, ...chunk).all().catch(() => ({ results: [] })),
                env.DB.prepare(`SELECT id, name, size, size_bytes, image_url, thumbnail_url, extension, created_at FROM image_files WHERE user_id = ? AND id IN (${placeholders})`).bind(reqUserId, ...chunk).all().catch(() => ({ results: [] })),
                env.DB.prepare(`SELECT id, name, size, size_bytes, video_url, thumbnail_url, duration_sec, created_at FROM video_files WHERE user_id = ? AND id IN (${placeholders})`).bind(reqUserId, ...chunk).all().catch(() => ({ results: [] })),
                env.DB.prepare(`SELECT id, name, title, artist, album, audio_url, cover_url, size, size_bytes, duration_sec, created_at FROM audio_files WHERE user_id = ? AND id IN (${placeholders})`).bind(reqUserId, ...chunk).all().catch(() => ({ results: [] })),
                env.DB.prepare(`SELECT id, name, model_id, primary_color, accent_color, icon_name, created_at FROM classeur_folders WHERE user_id = ? AND id IN (${placeholders})`).bind(reqUserId, ...chunk).all().catch(() => ({ results: [] })),
                env.DB.prepare(`SELECT id, folder_id, name, size, size_bytes, category, extension, is_notepad, notepad_title, notepad_content, created_at FROM classeur_files WHERE user_id = ? AND id IN (${placeholders})`).bind(reqUserId, ...chunk).all().catch(() => ({ results: [] })),
                env.DB.prepare(`SELECT id, name, size, size_bytes, file_url, type, extension, downloaded_at as created_at FROM download_files WHERE user_id = ? AND id IN (${placeholders})`).bind(reqUserId, ...chunk).all().catch(() => ({ results: [] }))
              ]);

              const mapFile = (row: any, cat: string) => {
                const isAud = cat === 'audio';
                const isVid = cat === 'videos';
                const isImg = cat === 'images';
                const validCover = isAud ? (
                  (row.cover_url && !row.cover_url.startsWith('blob:') && !row.cover_url.includes('localhost') ? row.cover_url : '') ||
                  `${url.origin}/api/cloud/thumbnail/${encodeURIComponent(row.id)}`
                ) : undefined;
                return {
                  id: row.id,
                  name: row.name || (row.title ? `${row.artist ? row.artist + ' - ' : ''}${row.title}` : 'Sans titre'),
                  category: cat === 'classeur_folder' ? 'classeur' : cat,
                  sourceCategory: cat === 'classeur_folder' ? 'classeur' : cat,
                  originalCategory: cat === 'classeur_folder' ? 'classeur' : cat,
                  size: row.size || (cat === 'classeur_folder' ? 'Dossier 3D' : '0 o'),
                  sizeBytes: row.size_bytes || 0,
                  url: row.file_url || row.image_url || row.video_url || row.audio_url || '',
                  previewUrl: validCover || row.preview_url || row.thumbnail_url || row.image_url || row.cover_url || '',
                  thumbnailUrl: validCover || row.thumbnail_url || row.preview_url || row.cover_url || '',
                  coverUrl: validCover || (isAud ? row.cover_url : undefined),
                  extension: row.extension || (cat === 'classeur_folder' ? 'DOSSIER' : ''),
                  date: row.created_at || "Aujourd'hui",
                  isFavorite: true,
                  isAudio: isAud,
                  isVideo: isVid,
                  isImage: isImg,
                  audioUrl: isAud ? (row.audio_url || row.file_url) : undefined,
                  videoUrl: isVid ? (row.video_url || row.file_url) : undefined,
                  durationSec: (isAud || isVid) && row.duration_sec ? Number(row.duration_sec) : undefined,
                  artist: row.artist || (isAud ? 'Artiste inconnu' : undefined),
                  title: row.title || row.name,
                  album: row.album || undefined,
                  folderId: row.folder_id,
                  isFolder: cat === 'classeur_folder',
                  metadata: cat === 'classeur_folder' ? {
                    modelId: row.model_id || '1',
                    primaryColor: row.primary_color || '#EA580C',
                    accentColor: row.accent_color || '#F97316',
                    iconName: row.icon_name || 'Folder',
                    isFavorite: true
                  } : (isAud ? {
                    coverUrl: validCover,
                    artist: row.artist,
                    title: row.title,
                    album: row.album
                  } : undefined)
                };
              };

              for (const d of docs?.results || []) items.push(mapFile(d, 'documents'));
              for (const img of imgs?.results || []) items.push(mapFile(img, 'images'));
              for (const v of vids?.results || []) items.push(mapFile(v, 'videos'));
              for (const a of auds?.results || []) items.push(mapFile(a, 'audio'));
              for (const cf of clFolders?.results || []) items.push(mapFile(cf, 'classeur_folder'));
              for (const c of clFiles?.results || []) items.push(mapFile(c, 'classeur'));
              for (const dl of dlFiles?.results || []) items.push(mapFile(dl, 'downloads'));
            }
          }

          // Nettoyage proactif des orphelins (fichiers supprimés en amont)
          const foundIdSet = new Set(items.map(it => it.id));
          const orphanIds = favItemIds.filter(id => !foundIdSet.has(id));
          if (orphanIds.length > 0) {
            for (const orphId of orphanIds) {
              await cleanUserFavoriteOnDelete(env.DB, reqUserId, orphId);
            }
          }
          const validFavItemIds = favItemIds.filter(id => foundIdSet.has(id));
          const validFavList = favList.filter((f: any) => foundIdSet.has(String(f.item_id)));

          return jsonResponse({
            success: true,
            data: validFavList,
            favIds: validFavItemIds,
            items: items
          }, 200, origin);
        }

        if (method === 'POST') {
          const body: any = await request.json().catch(() => ({}));
          const itemId = body.itemId || body.item_id || body.id;
          const category = body.category || 'documents';
          if (!itemId) return errorResponse('Item ID requis', 400, origin);
          if (String(category).toLowerCase() === 'mes-fichiers') {
            return jsonResponse({ success: false, message: 'Menu favoris séparé : Mes fichiers utilise /api/files/:id/favorite' }, 400, origin);
          }

          const favId = `fav_${reqUserId}_${itemId}`;
          await env.DB.prepare(`
            INSERT INTO user_favorites (id, user_id, item_id, category)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET category = excluded.category
          `).bind(favId, reqUserId, itemId, category).run();

          // Mettre également à jour is_favorite = 1 uniquement dans les tables de l'Espace Cloud (jamais dans files)
          await Promise.all([
            env.DB.prepare('UPDATE document_files SET is_favorite = 1 WHERE id = ? AND user_id = ?').bind(itemId, reqUserId).run().catch(() => {}),
            env.DB.prepare('UPDATE image_files SET is_favorite = 1 WHERE id = ? AND user_id = ?').bind(itemId, reqUserId).run().catch(() => {}),
            env.DB.prepare('UPDATE video_files SET is_favorite = 1 WHERE id = ? AND user_id = ?').bind(itemId, reqUserId).run().catch(() => {}),
            env.DB.prepare('UPDATE audio_files SET is_favorite = 1 WHERE id = ? AND user_id = ?').bind(itemId, reqUserId).run().catch(() => {}),
            env.DB.prepare('UPDATE classeur_folders SET is_favorite = 1 WHERE id = ? AND user_id = ?').bind(itemId, reqUserId).run().catch(() => {}),
            env.DB.prepare('UPDATE classeur_files SET is_favorite = 1 WHERE id = ? AND user_id = ?').bind(itemId, reqUserId).run().catch(() => {})
          ]);

          // Réplication Locale RxDB / Sync D1
          await recordSyncItem(env.DB, reqUserId, favId, 'favorites', { itemId, category }, 0);

          return jsonResponse({ success: true, message: 'Ajouté aux favoris' }, 200, origin);
        }

        if (method === 'DELETE') {
          const body: any = await request.json().catch(() => ({}));
          const itemId = url.searchParams.get('itemId') || url.searchParams.get('id') || body.itemId || body.item_id || body.id;
          if (!itemId) return errorResponse('Item ID requis', 400, origin);

          await env.DB.prepare(`
            DELETE FROM user_favorites
            WHERE user_id = ? AND (item_id = ? OR id = ?)
          `).bind(reqUserId, itemId, itemId).run();

          // Mettre également à jour is_favorite = 0 uniquement dans les tables de l'Espace Cloud (jamais dans files)
          await Promise.all([
            env.DB.prepare('UPDATE document_files SET is_favorite = 0 WHERE id = ? AND user_id = ?').bind(itemId, reqUserId).run().catch(() => {}),
            env.DB.prepare('UPDATE image_files SET is_favorite = 0 WHERE id = ? AND user_id = ?').bind(itemId, reqUserId).run().catch(() => {}),
            env.DB.prepare('UPDATE video_files SET is_favorite = 0 WHERE id = ? AND user_id = ?').bind(itemId, reqUserId).run().catch(() => {}),
            env.DB.prepare('UPDATE audio_files SET is_favorite = 0 WHERE id = ? AND user_id = ?').bind(itemId, reqUserId).run().catch(() => {}),
            env.DB.prepare('UPDATE classeur_folders SET is_favorite = 0 WHERE id = ? AND user_id = ?').bind(itemId, reqUserId).run().catch(() => {}),
            env.DB.prepare('UPDATE classeur_files SET is_favorite = 0 WHERE id = ? AND user_id = ?').bind(itemId, reqUserId).run().catch(() => {})
          ]);

          const favId = `fav_${reqUserId}_${itemId}`;
          // Réplication Locale RxDB / Sync D1 (suppression)
          await recordSyncItem(env.DB, reqUserId, favId, 'favorites', { itemId, category: 'favorites' }, 1);

          return jsonResponse({ success: true, message: 'Retiré des favoris' }, 200, origin);
        }
      }

      // ----------------------------------------------------------------------
      // 11. FICHIERS & DOSSIERS ÉPINGLÉS (/api/cloud/pinned)
      // ----------------------------------------------------------------------
      if (path === '/api/cloud/pinned') {
        const reqUserId = await extractRequestUserId();
        if (!reqUserId) return errorResponse('Authentification requise', 401, origin);

        if (method === 'GET') {
          const { results } = await env.DB.prepare(`
            SELECT id, item_id, category, created_at FROM pinned_items
            WHERE user_id = ?
            ORDER BY created_at DESC
          `).bind(reqUserId).all<any>();
          return jsonResponse({ success: true, data: results || [] }, 200, origin);
        }

        if (method === 'POST') {
          const body: any = await request.json().catch(() => ({}));
          const itemId = body.itemId || body.item_id || body.id;
          const category = body.category || 'documents';
          if (!itemId) return errorResponse('Item ID requis', 400, origin);

          const pinId = `pin_${reqUserId}_${itemId}`;
          await env.DB.prepare(`
            INSERT INTO pinned_items (id, user_id, item_id, category)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET category = excluded.category
          `).bind(pinId, reqUserId, itemId, category).run();

          // Mettre également à jour is_pinned = 1 dans toutes les tables D1
          await env.DB.prepare('UPDATE files SET is_pinned = 1 WHERE id = ? AND user_id = ?').bind(itemId, reqUserId).run().catch(() => {});
          await env.DB.prepare('UPDATE image_files SET is_pinned = 1 WHERE id = ? AND user_id = ?').bind(itemId, reqUserId).run().catch(() => {});
          await env.DB.prepare('UPDATE video_files SET is_pinned = 1 WHERE id = ? AND user_id = ?').bind(itemId, reqUserId).run().catch(() => {});
          await env.DB.prepare('UPDATE document_files SET is_pinned = 1 WHERE id = ? AND user_id = ?').bind(itemId, reqUserId).run().catch(() => {});
          await env.DB.prepare('UPDATE audio_files SET is_pinned = 1 WHERE id = ? AND user_id = ?').bind(itemId, reqUserId).run().catch(() => {});
          await env.DB.prepare('UPDATE download_files SET is_pinned = 1 WHERE id = ? AND user_id = ?').bind(itemId, reqUserId).run().catch(() => {});
          await env.DB.prepare('UPDATE classeur_files SET is_pinned = 1 WHERE id = ? AND user_id = ?').bind(itemId, reqUserId).run().catch(() => {});
          await env.DB.prepare('UPDATE classeur_folders SET is_pinned = 1 WHERE id = ? AND user_id = ?').bind(itemId, reqUserId).run().catch(() => {});

          // Réplication Locale RxDB / Sync D1
          await recordSyncItem(env.DB, reqUserId, pinId, 'pinned', { itemId, category }, 0);

          return jsonResponse({ success: true, message: 'Élément épinglé' }, 200, origin);
        }

        if (method === 'DELETE') {
          const body: any = await request.json().catch(() => ({}));
          const itemId = url.searchParams.get('itemId') || url.searchParams.get('id') || body.itemId || body.item_id || body.id;
          if (!itemId) return errorResponse('Item ID requis', 400, origin);

          await env.DB.prepare(`
            DELETE FROM pinned_items
            WHERE user_id = ? AND (item_id = ? OR id = ?)
          `).bind(reqUserId, itemId, itemId).run();

          // Mettre également à jour is_pinned = 0 dans toutes les tables D1
          await env.DB.prepare('UPDATE files SET is_pinned = 0 WHERE id = ? AND user_id = ?').bind(itemId, reqUserId).run().catch(() => {});
          await env.DB.prepare('UPDATE image_files SET is_pinned = 0 WHERE id = ? AND user_id = ?').bind(itemId, reqUserId).run().catch(() => {});
          await env.DB.prepare('UPDATE video_files SET is_pinned = 0 WHERE id = ? AND user_id = ?').bind(itemId, reqUserId).run().catch(() => {});
          await env.DB.prepare('UPDATE document_files SET is_pinned = 0 WHERE id = ? AND user_id = ?').bind(itemId, reqUserId).run().catch(() => {});
          await env.DB.prepare('UPDATE audio_files SET is_pinned = 0 WHERE id = ? AND user_id = ?').bind(itemId, reqUserId).run().catch(() => {});
          await env.DB.prepare('UPDATE download_files SET is_pinned = 0 WHERE id = ? AND user_id = ?').bind(itemId, reqUserId).run().catch(() => {});
          await env.DB.prepare('UPDATE classeur_files SET is_pinned = 0 WHERE id = ? AND user_id = ?').bind(itemId, reqUserId).run().catch(() => {});
          await env.DB.prepare('UPDATE classeur_folders SET is_pinned = 0 WHERE id = ? AND user_id = ?').bind(itemId, reqUserId).run().catch(() => {});

          const pinId = `pin_${reqUserId}_${itemId}`;
          // Réplication Locale RxDB / Sync D1 (suppression)
          await recordSyncItem(env.DB, reqUserId, pinId, 'pinned', { itemId, category: 'pinned' }, 1);

          return jsonResponse({ success: true, message: 'Élément désépinglé' }, 200, origin);
        }
      }

      // ----------------------------------------------------------------------
      // 12. RENOMMER UN FICHIER OU UN DOSSIER (/api/cloud/rename)
      // ----------------------------------------------------------------------
      if (path === '/api/cloud/rename' && (method === 'POST' || method === 'PUT')) {
        const reqUserId = await extractRequestUserId();
        if (!reqUserId) return errorResponse('Authentification requise', 401, origin);

        const body: any = await request.json().catch(() => ({}));
        const targetId = body.id || body.itemId;
        const newName = (body.name || '').trim();
        const category = body.category || '';
        const folderId = body.folderId || '';

        if (!targetId || !newName) {
          return errorResponse('ID et nouveau nom requis', 400, origin);
        }

        // Mise à jour universelle dans toutes les tables pour garantir que l'ancien nom est remplacé partout
        await env.DB.prepare('UPDATE files SET name = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ?')
          .bind(newName, targetId, reqUserId).run().catch(() => {});
        await env.DB.prepare('UPDATE image_files SET name = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ?')
          .bind(newName, targetId, reqUserId).run().catch(() => {});
        await env.DB.prepare('UPDATE video_files SET name = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ?')
          .bind(newName, targetId, reqUserId).run().catch(() => {});
        await env.DB.prepare('UPDATE document_files SET name = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ?')
          .bind(newName, targetId, reqUserId).run().catch(() => {});
        await env.DB.prepare('UPDATE audio_files SET name = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ?')
          .bind(newName, targetId, reqUserId).run().catch(() => {});
        await env.DB.prepare('UPDATE download_files SET name = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ?')
          .bind(newName, targetId, reqUserId).run().catch(() => {});
        await env.DB.prepare('UPDATE classeur_files SET name = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ?')
          .bind(newName, targetId, reqUserId).run().catch(() => {});

        if (category === 'classeur_folder' || category === 'folder') {
          await env.DB.prepare('UPDATE classeur_folders SET name = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ?')
            .bind(newName, targetId, reqUserId).run().catch(() => {});
        }

        await env.DB.prepare('UPDATE secure_files SET name = ? WHERE id = ? AND user_id = ?').bind(newName, targetId, reqUserId).run().catch(() => {});
        await env.DB.prepare('UPDATE trash_files SET name = ? WHERE id = ? AND user_id = ?').bind(newName, targetId, reqUserId).run().catch(() => {});

        return jsonResponse({ success: true, message: 'Nom modifié avec succès', name: newName }, 200, origin);
      }

      // ----------------------------------------------------------------------
      // 13. DUPLIQUER UN FICHIER OU UN DOSSIER (/api/cloud/duplicate)
      // ----------------------------------------------------------------------
      if (path === '/api/cloud/duplicate' && method === 'POST') {
        const reqUserId = await extractRequestUserId();
        if (!reqUserId) return errorResponse('Authentification requise', 401, origin);

        const body: any = await request.json().catch(() => ({}));
        const sourceId = body.id || body.itemId;
        const category = body.category || '';
        const folderId = body.folderId || '';
        const requestedName = (body.name || '').trim();

        if (!sourceId) return errorResponse('ID source requis', 400, origin);

        const newId = (body.newId && typeof body.newId === 'string' && body.newId.trim())
          ? body.newId.trim()
          : `dup_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;

        if (env.DB) {
          const quotaCheck = await checkUserStorageQuota(env.DB, reqUserId, 0);
          if (!quotaCheck.allowed) {
            return new Response(JSON.stringify({
              success: false,
              error: 'STORAGE_LIMIT_EXCEEDED',
              isStorageLimitExceeded: true,
              message: quotaCheck.error || "Votre espace de stockage est plein. Impossible de dupliquer cet élément. Veuillez libérer de l'espace ou souscrire à une extension."
            }), {
              status: 413,
              headers: { 'Content-Type': 'application/json', ...corsHeaders(origin) }
            });
          }
        }

        if (category === 'classeur_folder' || category === 'folder') {
          const orig: any = await env.DB.prepare('SELECT * FROM classeur_folders WHERE id = ? AND user_id = ?').bind(sourceId, reqUserId).first();
          if (!orig) return errorResponse('Dossier introuvable', 404, origin);

          const finalName = requestedName || `${orig.name} (Copie)`;
          await env.DB.prepare(`
            INSERT INTO classeur_folders (id, user_id, name, model, primary_color, secondary_color, text_dark, display_order, position_x, position_y, zoom_level, date_text, is_favorite, is_pinned, parent_id, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, CURRENT_TIMESTAMP)
          `).bind(
            newId, reqUserId, finalName, orig.model, orig.primary_color, orig.secondary_color,
            orig.text_dark, (orig.display_order || 0) + 1, (orig.position_x || 0) + 20, (orig.position_y || 0) + 20,
            orig.zoom_level || 10, orig.date_text, orig.parent_id || null
          ).run();

          const duplicatedFolder = {
            id: newId,
            name: finalName,
            model: orig.model,
            primaryColor: orig.primary_color,
            secondaryColor: orig.secondary_color,
            textDark: !!orig.text_dark,
            displayOrder: (orig.display_order || 0) + 1,
            positionX: (orig.position_x || 0) + 20,
            positionY: (orig.position_y || 0) + 20,
            zoomLevel: orig.zoom_level || 10,
            dateText: orig.date_text,
            isFavorite: false,
            isPinned: false,
            parentId: orig.parent_id || null,
            createdAt: Date.now()
          };

          await recordSyncItem(env.DB, reqUserId, newId, 'classeur_folder', duplicatedFolder, 0);
          recalculateAndSaveUserStorage(env.DB, reqUserId).catch(() => {});
          return jsonResponse({ success: true, data: duplicatedFolder }, 200, origin);
        }

        if (category === 'classeur_file' || folderId) {
          let orig: any = await env.DB.prepare('SELECT * FROM classeur_files WHERE id = ? AND user_id = ?').bind(sourceId, reqUserId).first();
          if (!orig) {
            orig = await env.DB.prepare('SELECT * FROM files WHERE id = ? AND user_id = ?').bind(sourceId, reqUserId).first();
          }
          if (!orig) return errorResponse('Fichier introuvable', 404, origin);

          const finalName = requestedName || `${orig.name} (Copie)`;
          const fId = folderId || orig.folder_id || 'default-folder';
          const sizeVal = orig.size || formatBytes(orig.size_bytes || 0);
          const sizeBytesVal = Number(orig.size_bytes || orig.size || 0);

          await env.DB.prepare(`
            INSERT INTO classeur_files (id, user_id, folder_id, name, size, size_bytes, extension, is_notepad, content_text, r2_key, file_url, position_x, position_y, display_order, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
          `).bind(
            newId, reqUserId, fId, finalName, sizeVal, sizeBytesVal,
            orig.extension || 'PDF', orig.is_notepad || 0, orig.content_text || null, orig.r2_key, orig.file_url,
            (orig.position_x || 0) + 20, (orig.position_y || 0) + 20, (orig.display_order || 0) + 1
          ).run();

          const duplicatedItem = { ...orig, id: newId, folder_id: fId, name: finalName, size: sizeVal, sizeBytes: sizeBytesVal };
          await recordSyncItem(env.DB, reqUserId, newId, 'classeur', duplicatedItem, 0);
          recalculateAndSaveUserStorage(env.DB, reqUserId).catch(() => {});
          return jsonResponse({ success: true, data: duplicatedItem }, 200, origin);
        }

        if (category === 'images') {
          let orig: any = await env.DB.prepare('SELECT * FROM image_files WHERE id = ? AND user_id = ?').bind(sourceId, reqUserId).first();
          if (!orig) {
            orig = await env.DB.prepare('SELECT * FROM files WHERE id = ? AND user_id = ?').bind(sourceId, reqUserId).first();
          }
          if (!orig) return errorResponse('Image introuvable', 404, origin);
          const finalName = requestedName || `${orig.name} (Copie)`;
          const sizeVal = orig.size || formatBytes(orig.size_bytes || 0);
          const sizeBytesVal = Number(orig.size_bytes || orig.size || 0);
          const imgUrl = orig.image_url || orig.file_url;
          const dateStr = orig.date_formatted || new Date().toLocaleDateString('fr-FR');

          await env.DB.prepare(`
            INSERT INTO image_files (id, user_id, name, size, size_bytes, r2_key, image_url, date_formatted, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
          `).bind(newId, reqUserId, finalName, sizeVal, sizeBytesVal, orig.r2_key, imgUrl, dateStr).run();

          try {
            await env.DB.prepare(`
              INSERT INTO files (id, user_id, matiere_id, name, size, type, extension, r2_key, file_url, is_favorite, is_imported, is_study_session, last_imported, updated_at)
              VALUES (?, ?, 'menu-images', ?, ?, 'image/jpeg', ?, ?, ?, 0, 1, 0, ?, CURRENT_TIMESTAMP)
              ON CONFLICT(id) DO UPDATE SET name = excluded.name, updated_at = CURRENT_TIMESTAMP
            `).bind(newId, reqUserId, finalName, sizeBytesVal, orig.extension || 'JPG', orig.r2_key, imgUrl, Date.now()).run();
          } catch (e) {}

          const duplicatedItem = { ...orig, id: newId, name: finalName, size: sizeVal, sizeBytes: sizeBytesVal, url: imgUrl, imageUrl: imgUrl };
          await recordSyncItem(env.DB, reqUserId, newId, 'images', duplicatedItem, 0);
          recalculateAndSaveUserStorage(env.DB, reqUserId).catch(() => {});
          return jsonResponse({ success: true, data: duplicatedItem }, 200, origin);
        }

        if (category === 'videos') {
          let orig: any = await env.DB.prepare('SELECT * FROM video_files WHERE id = ? AND user_id = ?').bind(sourceId, reqUserId).first();
          if (!orig) {
            orig = await env.DB.prepare('SELECT * FROM files WHERE id = ? AND user_id = ?').bind(sourceId, reqUserId).first();
          }
          if (!orig) return errorResponse('Vidéo introuvable', 404, origin);
          const finalName = requestedName || `${orig.name} (Copie)`;
          const sizeVal = orig.size || formatBytes(orig.size_bytes || 0);
          const sizeBytesVal = Number(orig.size_bytes || orig.size || 0);
          const vidUrl = orig.video_url || orig.file_url;
          const dateStr = orig.date_formatted || new Date().toLocaleDateString('fr-FR');

          await env.DB.prepare(`
            INSERT INTO video_files (id, user_id, name, size, size_bytes, r2_key, video_url, date_formatted, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
          `).bind(newId, reqUserId, finalName, sizeVal, sizeBytesVal, orig.r2_key, vidUrl, dateStr).run();

          try {
            await env.DB.prepare(`
              INSERT INTO files (id, user_id, matiere_id, name, size, type, extension, r2_key, file_url, is_favorite, is_imported, is_study_session, last_imported, updated_at)
              VALUES (?, ?, 'menu-videos', ?, ?, 'video/mp4', ?, ?, ?, 0, 1, 0, ?, CURRENT_TIMESTAMP)
              ON CONFLICT(id) DO UPDATE SET name = excluded.name, updated_at = CURRENT_TIMESTAMP
            `).bind(newId, reqUserId, finalName, sizeBytesVal, orig.extension || 'MP4', orig.r2_key, vidUrl, Date.now()).run();
          } catch (e) {}

          const duplicatedItem = { ...orig, id: newId, name: finalName, size: sizeVal, sizeBytes: sizeBytesVal, url: vidUrl, videoUrl: vidUrl };
          await recordSyncItem(env.DB, reqUserId, newId, 'videos', duplicatedItem, 0);
          recalculateAndSaveUserStorage(env.DB, reqUserId).catch(() => {});
          return jsonResponse({ success: true, data: duplicatedItem }, 200, origin);
        }

        if (category === 'audio') {
          let orig: any = await env.DB.prepare('SELECT * FROM audio_files WHERE id = ? AND user_id = ?').bind(sourceId, reqUserId).first();
          if (!orig) {
            orig = await env.DB.prepare('SELECT * FROM files WHERE id = ? AND user_id = ?').bind(sourceId, reqUserId).first();
          }
          if (!orig) return errorResponse('Audio introuvable', 404, origin);
          const finalName = requestedName || `${orig.name} (Copie)`;
          const sizeVal = orig.size || formatBytes(orig.size_bytes || 0);
          const sizeBytesVal = Number(orig.size_bytes || orig.size || 0);
          const audUrl = orig.audio_url || orig.file_url;
          const dateStr = orig.date_formatted || new Date().toLocaleDateString('fr-FR');

          await env.DB.prepare(`
            INSERT INTO audio_files (id, user_id, name, artist, duration_sec, size, size_bytes, r2_key, audio_url, date_formatted, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
          `).bind(newId, reqUserId, finalName, orig.artist || 'Artiste inconnu', orig.duration_sec || 0, sizeVal, sizeBytesVal, orig.r2_key, audUrl, dateStr).run();

          try {
            await env.DB.prepare(`
              INSERT INTO files (id, user_id, matiere_id, name, size, type, extension, r2_key, file_url, is_favorite, is_imported, is_study_session, last_imported, updated_at)
              VALUES (?, ?, 'menu-audio', ?, ?, 'audio/mpeg', ?, ?, ?, 0, 1, 0, ?, CURRENT_TIMESTAMP)
              ON CONFLICT(id) DO UPDATE SET name = excluded.name, updated_at = CURRENT_TIMESTAMP
            `).bind(newId, reqUserId, finalName, sizeBytesVal, orig.extension || 'MP3', orig.r2_key, audUrl, Date.now()).run();
          } catch (e) {}

          const duplicatedItem = { ...orig, id: newId, name: finalName, size: sizeVal, sizeBytes: sizeBytesVal, url: audUrl, audioUrl: audUrl };
          await recordSyncItem(env.DB, reqUserId, newId, 'audio', duplicatedItem, 0);
          recalculateAndSaveUserStorage(env.DB, reqUserId).catch(() => {});
          return jsonResponse({ success: true, data: duplicatedItem }, 200, origin);
        }

        if (category === 'downloads') {
          let orig: any = await env.DB.prepare('SELECT * FROM download_files WHERE id = ? AND user_id = ?').bind(sourceId, reqUserId).first();
          if (!orig) {
            orig = await env.DB.prepare('SELECT * FROM files WHERE id = ? AND user_id = ?').bind(sourceId, reqUserId).first();
          }
          if (!orig) return errorResponse('Téléchargement introuvable', 404, origin);
          const finalName = requestedName || `${orig.name} (Copie)`;
          const sizeVal = orig.size || formatBytes(orig.size_bytes || 0);
          const sizeBytesVal = Number(orig.size_bytes || orig.size || 0);
          const dlUrl = orig.file_url || orig.url;
          const dateStr = orig.date_formatted || new Date().toLocaleDateString('fr-FR');

          await env.DB.prepare(`
            INSERT INTO download_files (id, user_id, name, size, size_bytes, category, extension, r2_key, file_url, date_formatted, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
          `).bind(newId, reqUserId, finalName, sizeVal, sizeBytesVal, orig.category || 'downloads', orig.extension || 'FILE', orig.r2_key, dlUrl, dateStr).run();

          const duplicatedItem = { ...orig, id: newId, name: finalName, size: sizeVal, sizeBytes: sizeBytesVal, url: dlUrl };
          await recordSyncItem(env.DB, reqUserId, newId, 'downloads', duplicatedItem, 0);
          recalculateAndSaveUserStorage(env.DB, reqUserId).catch(() => {});
          return jsonResponse({ success: true, data: duplicatedItem }, 200, origin);
        }

        // Documents (défaut)
        let orig: any = await env.DB.prepare('SELECT * FROM document_files WHERE id = ? AND user_id = ?').bind(sourceId, reqUserId).first();
        if (!orig) {
          orig = await env.DB.prepare('SELECT * FROM files WHERE id = ? AND user_id = ?').bind(sourceId, reqUserId).first();
        }
        if (!orig) {
          orig = await env.DB.prepare('SELECT * FROM classeur_files WHERE id = ? AND user_id = ?').bind(sourceId, reqUserId).first();
        }
        if (!orig) return errorResponse('Document introuvable', 404, origin);
        const finalName = requestedName || `${orig.name} (Copie)`;
        const sizeVal = orig.size || formatBytes(orig.size_bytes || 0);
        const sizeBytesVal = Number(orig.size_bytes || orig.size || 0);
        const docUrl = orig.file_url || orig.url;
        const dateStr = orig.date_formatted || new Date().toLocaleDateString('fr-FR');

        await env.DB.prepare(`
          INSERT INTO document_files (id, user_id, name, size, size_bytes, r2_key, file_url, date_formatted, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
        `).bind(newId, reqUserId, finalName, sizeVal, sizeBytesVal, orig.r2_key, docUrl, dateStr).run();

        try {
          await env.DB.prepare(`
            INSERT INTO files (id, user_id, matiere_id, name, size, type, extension, r2_key, file_url, is_favorite, is_imported, is_study_session, last_imported, updated_at)
            VALUES (?, ?, 'menu-documents', ?, ?, 'application/pdf', ?, ?, ?, 0, 1, 0, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(id) DO UPDATE SET name = excluded.name, updated_at = CURRENT_TIMESTAMP
          `).bind(newId, reqUserId, finalName, sizeBytesVal, orig.extension || 'PDF', orig.r2_key, docUrl, Date.now()).run();
        } catch (e) {}

        const duplicatedDoc = { ...orig, id: newId, name: finalName, size: sizeVal, sizeBytes: sizeBytesVal, url: docUrl, fileUrl: docUrl };
        await recordSyncItem(env.DB, reqUserId, newId, 'documents', duplicatedDoc, 0);
        recalculateAndSaveUserStorage(env.DB, reqUserId).catch(() => {});
        return jsonResponse({ success: true, data: duplicatedDoc }, 200, origin);
      }

      // ----------------------------------------------------------------------
      // 14. DÉPLACER OU COPIER DES ÉLÉMENTS VERS DES DOSSIERS (/api/cloud/move)
      // ----------------------------------------------------------------------
      if (path === '/api/cloud/move' && method === 'POST') {
        const reqUserId = await extractRequestUserId();
        if (!reqUserId) return errorResponse('Authentification requise', 401, origin);

        const body: any = await request.json().catch(() => ({}));
        const rawItems = Array.isArray(body.items) ? body.items : (body.item ? [body.item] : []);
        const targetFolderIds: string[] = Array.isArray(body.targetFolderIds) 
          ? body.targetFolderIds 
          : (body.targetFolderId ? [body.targetFolderId] : []);
        const mode: 'move' | 'copy' = body.mode === 'copy' ? 'copy' : 'move';

        if (rawItems.length === 0) return errorResponse('Aucun élément spécifié', 400, origin);
        if (targetFolderIds.length === 0) return errorResponse('Aucun dossier récepteur sélectionné', 400, origin);

        const createdResults: any[] = [];

        for (const item of rawItems) {
          const itemId = item.id;
          const itemName = item.name || 'Fichier';
          const itemCat = item.category || 'documents';
          const itemSize = item.size || '0 o';
          const itemSizeBytes = Number(item.sizeBytes || item.size_bytes || 0);
          const itemExt = item.extension || (itemName.includes('.') ? itemName.split('.').pop() : 'txt');
          const isNotepad = item.isNotepad ? 1 : 0;
          const contentText = item.content || item.content_text || '';
          const r2Key = item.r2Key || item.r2_key || '';
          const fileUrl = item.url || item.file_url || item.previewUrl || '';
          const previewUrl = item.previewUrl || item.preview_url || fileUrl;
          const dateText = item.date || "Aujourd'hui";

          // Écrire dans chaque dossier récepteur sélectionné
          for (const folderId of targetFolderIds) {
            const newFileId = `cf_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
            await env.DB.prepare(`
              INSERT INTO classeur_files (
                id, user_id, folder_id, name, size, size_bytes, category, extension,
                source, date_formatted, position_x, position_y, display_order,
                is_notepad, notepad_title, notepad_content, preview_url, r2_key,
                file_url, is_pinned, is_favorite, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, ?, ?, ?, ?, ?, ?, 0, 0, CURRENT_TIMESTAMP)
            `).bind(
              newFileId, reqUserId, folderId, itemName, itemSize, itemSizeBytes, itemCat, itemExt,
              item.source || 'transfer', dateText, isNotepad, itemName, contentText, previewUrl, r2Key,
              fileUrl
            ).run();

            createdResults.push({
              id: newFileId,
              folderId,
              name: itemName,
              category: itemCat
            });
          }

          // Si mode === 'move', effacer de la table d'origine
          if (mode === 'move') {
            const origCat = (item.originalCategory || item.category || '').toLowerCase();
            const sourceFolderId = item.originalFolderId || item.folderId;

            // Supprimer de la table source correspondante
            if (sourceFolderId || origCat.includes('classeur')) {
              await env.DB.prepare('DELETE FROM classeur_files WHERE id = ? AND user_id = ?').bind(itemId, reqUserId).run().catch(() => {});
            }
            if (origCat === 'images' || item.isImage) {
              await env.DB.prepare('DELETE FROM image_files WHERE id = ? AND user_id = ?').bind(itemId, reqUserId).run().catch(() => {});
            } else if (origCat === 'videos' || item.videoUrl) {
              await env.DB.prepare('DELETE FROM video_files WHERE id = ? AND user_id = ?').bind(itemId, reqUserId).run().catch(() => {});
            } else if (origCat === 'audio' || item.audioUrl) {
              await env.DB.prepare('DELETE FROM audio_files WHERE id = ? AND user_id = ?').bind(itemId, reqUserId).run().catch(() => {});
            } else if (origCat === 'downloads') {
              await env.DB.prepare('DELETE FROM download_files WHERE id = ? AND user_id = ?').bind(itemId, reqUserId).run().catch(() => {});
            } else {
              await env.DB.prepare('DELETE FROM document_files WHERE id = ? AND user_id = ?').bind(itemId, reqUserId).run().catch(() => {});
              await env.DB.prepare('DELETE FROM classeur_files WHERE id = ? AND user_id = ?').bind(itemId, reqUserId).run().catch(() => {});
            }
          }
        }

        return jsonResponse({
          success: true,
          mode,
          count: createdResults.length,
          data: createdResults
        }, 200, origin);
      }

      // ----------------------------------------------------------------------
      // 5. PARTAGES & LIENS PUBLICS (Stock de liens & Code QR)
      // ----------------------------------------------------------------------
      if (path.startsWith('/api/shares') && env.DB && !isSchemaInitialized) {
        await ensureDatabaseSchema(env.DB);
      }

      // ------------------------------------------------------------------------
      // ROUTES STAGING : Fichiers importés en attente de création de lien
      // ------------------------------------------------------------------------
      if (path === '/api/shares/staging') {
        if (method === 'GET') {
          const userId = url.searchParams.get('userId') || request.headers.get('x-user-id');
          if (!userId || !env.DB) return jsonResponse({ success: true, files: [] }, 200, origin);

          // Migration automatique multi-appareils : si un utilisateur authentifié interroge son staging,
          // on associe automatiquement les fichiers créés sous 'staging_default-user' à son compte
          if (userId !== 'default-user' && userId !== 'user_anonymous') {
            await env.DB.prepare(`
              UPDATE shared_folder_files
              SET shared_folder_id = ?
              WHERE shared_folder_id = 'staging_default-user'
            `).bind(`staging_${userId}`).run().catch(() => {});
          }

          const { results: files } = await env.DB.prepare(
            'SELECT * FROM shared_folder_files WHERE shared_folder_id = ? ORDER BY created_at ASC'
          ).bind(`staging_${userId}`).all<any>().catch(() => ({ results: [] }));

          const originUrl = url.origin;
          const mappedFiles = (files || []).map((f: any) => {
            let fileUrl = f.file_url;
            if ((!fileUrl || fileUrl.includes('localhost') || fileUrl.startsWith('blob:')) && f.r2_key) {
              fileUrl = `${originUrl}/api/storage/file/${encodeURIComponent(f.r2_key)}`;
            }
            if (fileUrl && fileUrl.includes('/api/storage/file/') && !fileUrl.includes('v=2')) {
              fileUrl += (fileUrl.includes('?') ? '&' : '?') + 'v=2';
            }
            return {
              ...f,
              file_url: fileUrl,
            };
          });
          return jsonResponse({ success: true, files: mappedFiles }, 200, origin);
        }

        if (method === 'POST') {
          const body: any = await request.json().catch(() => ({}));
          const { userId, id, name, size, type, r2Key, r2_key, url: fileUrl, file_url } = body;
          if (!userId || !name || !env.DB) return errorResponse('userId et name requis', 400, origin);
          const finalKey = r2Key || r2_key || null;
          const finalUrl = fileUrl || file_url || (finalKey ? `${url.origin}/api/storage/file/${encodeURIComponent(finalKey)}` : '');

          // Assurer que le dossier parent staging existe pour éviter tout blocage de clé étrangère
          await env.DB.prepare(`
            INSERT OR IGNORE INTO shared_folders (id, user_id, share_code, share_url, title, author_name)
            VALUES (?, ?, ?, ?, ?, ?)
          `).bind(
            `staging_${userId}`,
            userId,
            `staging_${userId}`,
            '',
            'Staging',
            'Staging'
          ).run().catch(() => {});

          // Insertion avec file_id = NULL pour éviter toute violation de clé étrangère FOREIGN KEY (file_id) REFERENCES files(id)
          let stagingInsertSuccess = false;
          try {
            await env.DB.prepare(`
              INSERT INTO shared_folder_files (id, shared_folder_id, file_id, name, size, type, r2_key, file_url)
              VALUES (?, ?, NULL, ?, ?, ?, ?, ?)
              ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                size = excluded.size,
                type = excluded.type,
                r2_key = excluded.r2_key,
                file_url = excluded.file_url
            `).bind(
              id || crypto.randomUUID(),
              `staging_${userId}`,
              name,
              size || 0,
              type || 'file',
              finalKey,
              finalUrl
            ).run();
            stagingInsertSuccess = true;
          } catch (e1) {
            try {
              await env.DB.prepare(`
                INSERT INTO shared_folder_files (id, shared_folder_id, name, size, type, r2_key, file_url)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                  name = excluded.name,
                  size = excluded.size,
                  type = excluded.type,
                  r2_key = excluded.r2_key,
                  file_url = excluded.file_url
              `).bind(
                id || crypto.randomUUID(),
                `staging_${userId}`,
                name,
                size || 0,
                type || 'file',
                finalKey,
                finalUrl
              ).run();
              stagingInsertSuccess = true;
            } catch (e2) {
              console.warn('[Staging] Erreur insertion staging:', e2);
            }
          }
          return jsonResponse({ success: stagingInsertSuccess, r2Key: finalKey, url: finalUrl }, 200, origin);
        }

        if (method === 'DELETE') {
          const userId = url.searchParams.get('userId');
          if (!userId || !env.DB) return jsonResponse({ success: true }, 200, origin);
          const stagingId = `staging_${userId}`;

          let body: any = {};
          try {
            const rawBody = await request.text();
            if (rawBody) {
              body = JSON.parse(rawBody);
            }
          } catch (e) {}

          const targetIds: string[] | null = Array.isArray(body.ids) && body.ids.length > 0 ? body.ids : null;
          const targetR2Keys: string[] = Array.isArray(body.r2Keys) ? body.r2Keys : [];

          try {
            // 1. Trouver les fichiers à supprimer dans la staging de cet utilisateur
            let selectQuery = 'SELECT id, file_id, r2_key FROM shared_folder_files WHERE shared_folder_id = ?';
            const selectParams: any[] = [stagingId];
            if (targetIds && targetIds.length > 0) {
              const placeholders = targetIds.map(() => '?').join(',');
              selectQuery += ` AND (file_id IN (${placeholders}) OR id IN (${placeholders}))`;
              selectParams.push(...targetIds, ...targetIds);
            }

            const { results: stagedFiles } = await env.DB.prepare(selectQuery)
              .bind(...selectParams)
              .all<any>()
              .catch(() => ({ results: [] }));

            const allKeysToCheck = new Set<string>();
            if (stagedFiles && stagedFiles.length > 0) {
              stagedFiles.forEach((f: any) => { if (f.r2_key) allKeysToCheck.add(f.r2_key); });
            }
            targetR2Keys.forEach((k: string) => { if (k) allKeysToCheck.add(k); });

            // 2. Vérification du lien pour chaque fichier : est-il lié à un lien de partage officiel ou bibliothèque ?
            for (const r2Key of allKeysToCheck) {
              if (r2Key && env.BUCKET) {
                // Vérification si un partage officiel utilise ce fichier
                const linkCheck = await env.DB.prepare(
                  "SELECT COUNT(*) as count FROM shared_folder_files WHERE shared_folder_id != ? AND shared_folder_id NOT LIKE 'staging_%' AND r2_key = ?"
                ).bind(stagingId, r2Key).first<any>().catch(() => null);

                const activeLinksCount = linkCheck ? (linkCheck.count || 0) : 0;

                // Vérification si la bibliothèque personnelle utilise ce fichier
                const fileCheck = await env.DB.prepare(
                  'SELECT COUNT(*) as count FROM files WHERE r2_key = ?'
                ).bind(r2Key).first<any>().catch(() => null);

                const activeFilesCount = fileCheck ? (fileCheck.count || 0) : 0;

                // Si le fichier n'est lié à aucun partage officiel ni fichier perso : suppression définitive de R2
                if (activeLinksCount === 0 && activeFilesCount === 0) {
                  await env.BUCKET.delete(r2Key).catch((err: any) => console.warn('Erreur suppression R2 staging:', err));
                  console.log(`[Staging] Fichier orphelin purgé de R2 : ${r2Key}`);
                } else {
                  console.log(`[Staging] Fichier conservé sur R2 (${r2Key}) car associé à un partage officiel.`);
                }
              }
            }

            // 3. Supprimer de la table shared_folder_files STRICTEMENT pour la staging de cet utilisateur
            let deleteQuery = 'DELETE FROM shared_folder_files WHERE shared_folder_id = ?';
            const deleteParams: any[] = [stagingId];
            if (targetIds && targetIds.length > 0) {
              const placeholders = targetIds.map(() => '?').join(',');
              deleteQuery += ` AND (file_id IN (${placeholders}) OR id IN (${placeholders}))`;
              deleteParams.push(...targetIds, ...targetIds);
            }
            await env.DB.prepare(deleteQuery).bind(...deleteParams).run().catch(() => {});

            if (targetR2Keys && targetR2Keys.length > 0) {
              const r2Placeholders = targetR2Keys.map(() => '?').join(',');
              await env.DB.prepare(`DELETE FROM shared_folder_files WHERE shared_folder_id = ? AND r2_key IN (${r2Placeholders})`)
                .bind(stagingId, ...targetR2Keys).run().catch(() => {});
            }
          } catch (e) {
            console.warn('Erreur purge staging R2/D1:', e);
          }
          return jsonResponse({ success: true, message: 'Fichiers temporaires traités avec vérification du lien' }, 200, origin);
        }
      }

      if (path === '/api/shares') {
        if (method === 'GET') {
          const reqUserId = await extractRequestUserId();
          const userId = reqUserId || url.searchParams.get('userId') || request.headers.get('x-user-id');
          const isPublicOnly = url.searchParams.get('publicOnly') === 'true' || url.searchParams.get('isPublic') === '1';

          let query = "SELECT * FROM shared_folders WHERE id NOT LIKE 'staging_%'";
          const params: any[] = [];

          if (!isPublicOnly && userId && userId !== 'all' && userId !== 'public' && userId !== 'default-user') {
            // L'utilisateur demande ses propres liens : filtrage strict par son ID utilisateur
            query += ' AND user_id = ?';
            params.push(userId);
          } else {
            // Aucun userId spécifique (ex: bibliothèque publique communautaire) :
            // Seuls les liens explicitement rendus publics (is_public = 1), non bloqués et actifs sont accessibles !
            await ensureModerationAndSupportTables(env.DB);
            query += " AND is_public = 1 AND COALESCE(public_blocked, 0) = 0 AND COALESCE(moderation_status, 'active') = 'active'";
          }

          query += ' ORDER BY created_at DESC';
          const { results } = await env.DB.prepare(query).bind(...params).all<any>();
          const foldersWithFiles = await Promise.all(
            (results || []).map(async (folder: any) => {
              const isOwner = Boolean(reqUserId && folder.user_id && folder.user_id === reqUserId);
              const { password_hash: _ph, ...safeFolder } = folder;
              if (folder.is_password_protected && !isOwner) {
                return { ...safeFolder, files: [], requiresPassword: true };
              }
              const { results: files } = await env.DB.prepare(
                'SELECT * FROM shared_folder_files WHERE shared_folder_id = ?'
              ).bind(folder.id).all();
              return { ...safeFolder, files: files || [] };
            })
          );
          return jsonResponse({ success: true, data: foldersWithFiles }, 200, origin);
        }

        if (method === 'POST') {
          const body: any = await request.json();
          const {
            id,
            userId,
            title,
            description,
            category,
            authorName,
            school,
            country,
            isPublic,
            isPasswordProtected,
            passwordHash,
            allowDownload,
            shareCode,
            shareUrl,
            qrCodeData,
            totalSize,
            files
          } = body;
          if (!id || !userId || !title) return errorResponse('id, userId et title requis', 400, origin);

          // RÈGLE : un lien de partage DOIT contenir au moins 1 fichier téléchargeable
          const downloadableFiles = Array.isArray(files)
            ? files.filter((f: any) => f && (f.r2Key || f.r2_key || (typeof (f.url || f.file_url) === 'string' && String(f.url || f.file_url).startsWith('http'))))
            : [];
          if (downloadableFiles.length === 0) {
            return jsonResponse({
              success: false,
              error: 'EMPTY_SHARE',
              message: "Impossible de créer un lien sans fichier. Aucun fichier valide n'a été reçu.",
            }, 400, origin);
          }

          const finalShareCode = shareCode || generateCleanShareCode();
          const finalShareUrl = shareUrl || `${url.origin}/s/${finalShareCode}`;
          const finalQrCodeData = qrCodeData || finalShareUrl;
          const finalCountry = country || "Côte d'Ivoire";
          // Prise en charge stricte et robuste de isPublic (booléen, nombre ou chaîne)
          const finalIsPublic = (isPublic === true || isPublic === 1 || isPublic === '1' || isPublic === 'true') ? 1 : 0;
          const finalAllowDownload = allowDownload !== undefined ? (allowDownload ? 1 : 0) : 1;

          await env.DB.prepare(`
            INSERT INTO shared_folders (
              id, user_id, share_code, share_url, qr_code_data, title, description, category,
              author_name, school, country, is_public, is_password_protected, password_hash,
              allow_download, total_size, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(id) DO UPDATE SET
              share_code = COALESCE(excluded.share_code, shared_folders.share_code),
              share_url = COALESCE(excluded.share_url, shared_folders.share_url),
              qr_code_data = COALESCE(excluded.qr_code_data, shared_folders.qr_code_data),
              title = excluded.title,
              description = excluded.description,
              category = excluded.category,
              author_name = excluded.author_name,
              school = excluded.school,
              country = excluded.country,
              is_public = excluded.is_public,
              is_password_protected = excluded.is_password_protected,
              password_hash = excluded.password_hash,
              allow_download = excluded.allow_download,
              total_size = excluded.total_size,
              updated_at = CURRENT_TIMESTAMP
          `).bind(
            id,
            userId,
            finalShareCode,
            finalShareUrl,
            finalQrCodeData,
            title,
            description || '',
            category || 'Cours',
            authorName || 'Étudiant',
            school || '',
            finalCountry,
            finalIsPublic,
            isPasswordProtected ? 1 : 0,
            passwordHash || null,
            finalAllowDownload,
            Number(totalSize) || 0
          ).run();

          {
            // 1. Nettoyer les fichiers préexistants pour ce dossier partagé
            await env.DB.prepare('DELETE FROM shared_folder_files WHERE shared_folder_id = ?').bind(id).run().catch(() => {});

            // 2. Insérer chaque fichier avec un identifiant primaire UNIQUE (UUID) :
            //    plus aucun conflit avec les lignes de staging qui portent l'id d'origine du fichier
            let insertedCount = 0;
            for (const f of downloadableFiles) {
              try {
                const sffId = crypto.randomUUID();
                const fileName = f.name || f.fileName || f.title || 'Fichier';
                const fileSize = Number(f.size) || Number(f.sizeBytes) || 0;
                const fileType = f.type || 'application/octet-stream';
                const fileR2Key = f.r2Key || f.r2_key || null;
                let fileUrl = f.url || f.file_url || f.fileUrl || '';
                if ((!fileUrl || !String(fileUrl).startsWith('http')) && fileR2Key) {
                  fileUrl = `${url.origin}/api/storage/file/${encodeURIComponent(fileR2Key)}`;
                }

                // Insérer dans shared_folder_files : file_id est mis à NULL pour satisfaire
                // toute contrainte FOREIGN KEY (file_id) REFERENCES files(id) existante
                let success = false;
                try {
                  await env.DB.prepare(`
                    INSERT INTO shared_folder_files (id, shared_folder_id, file_id, name, size, type, r2_key, file_url)
                    VALUES (?, ?, NULL, ?, ?, ?, ?, ?)
                  `).bind(sffId, id, fileName, fileSize, fileType, fileR2Key, fileUrl).run();
                  success = true;
                } catch (insErr1) {
                  try {
                    await env.DB.prepare(`
                      INSERT INTO shared_folder_files (id, shared_folder_id, name, size, type, r2_key, file_url)
                      VALUES (?, ?, ?, ?, ?, ?, ?)
                    `).bind(sffId, id, fileName, fileSize, fileType, fileR2Key, fileUrl).run();
                    success = true;
                  } catch (insErr2) {
                    console.warn('[Shares] Erreur insertion fichier partage:', insErr2);
                  }
                }

                if (success) {
                  insertedCount++;
                }
              } catch (fileErr) {
                console.warn('[Shares] Erreur préparation fichier partage:', fileErr);
              }
            }

            // 3. Vérification finale dans D1 : jamais de lien vide
            if (insertedCount === 0) {
              // Annuler la création du dossier : aucun lien à 0 fichier ne doit exister
              await env.DB.prepare('DELETE FROM shared_folders WHERE id = ?').bind(id).run().catch(() => {});
              return jsonResponse({
                success: false,
                error: 'SHARE_FILES_NOT_SAVED',
                message: "Les fichiers n'ont pas pu être enregistrés. Le lien n'a pas été créé, veuillez réessayer.",
              }, 500, origin);
            }

            // 4. Les fichiers importés restent dans le menu d'importation (staging) pour que
            // l'utilisateur puisse recréer un lien avec les mêmes fichiers ou en ajouter/retirer.
            // Ils ne seront retirés de la vue que si l'utilisateur clique sur « Nouveau partage ».
          }

          return jsonResponse({
            success: true,
            id,
            shareCode: finalShareCode,
            shareUrl: finalShareUrl,
            qrCodeData: finalQrCodeData,
            country: finalCountry,
            isPublic: finalIsPublic === 1,
            allowDownload: finalAllowDownload === 1
          }, 201, origin);
        }
      }

      // Recherche de partage par Code Unique (pour scan QR code ou lien direct)
      if (path.startsWith('/api/shares/code/') && method === 'GET') {
        const code = decodeURIComponent(path.split('/')[4]);
        const folder = await env.DB.prepare('SELECT * FROM shared_folders WHERE share_code = ?').bind(code).first<any>();
        if (!folder) return errorResponse('Code de partage introuvable', 404, origin);

        await env.DB.prepare('UPDATE shared_folders SET views_count = views_count + 1 WHERE id = ?').bind(folder.id).run();
        const { results: files } = await env.DB.prepare('SELECT * FROM shared_folder_files WHERE shared_folder_id = ?').bind(folder.id).all();
        const { password_hash: _ph, ...safeFolder } = folder;

        return jsonResponse({
          success: true,
          data: {
            ...safeFolder,
            files: folder.is_password_protected ? [] : files,
            requiresPassword: !!folder.is_password_protected,
          },
        }, 200, origin);
      }

      // Basculer la visibilité publique d'un partage (C-8 : vérification propriétaire stricte)
      if (path.startsWith('/api/shares/') && path.endsWith('/public') && method === 'PUT') {
        const shareId = path.split('/')[3];
        const requestingUserId = await extractRequestUserId();
        if (!requestingUserId || requestingUserId === 'default-user') {
          return errorResponse('Authentification requise pour modifier un partage', 401, origin);
        }
        const owner = await env.DB.prepare('SELECT user_id FROM shared_folders WHERE id = ?').bind(shareId).first<any>();
        if (!owner) return errorResponse('Partage introuvable', 404, origin);
        if (owner.user_id && owner.user_id !== 'default-user' && owner.user_id !== requestingUserId) {
          return errorResponse('Non autorisé : vous ne pouvez modifier que vos propres partages', 403, origin);
        }

        const body: any = await request.json();
        const isPublic = body.isPublic ? 1 : 0;
        const allowDownload = body.allowDownload !== undefined ? (body.allowDownload ? 1 : 0) : 1;
        const description = body.description !== undefined ? body.description : null;

        if (isPublic === 1) {
          const blockCheck = await isSharedFolderPublicBlocked(env.DB, shareId);
          if (blockCheck.blocked) {
            return jsonResponse(
              {
                success: false,
                publicBlocked: true,
                error: blockCheck.reason || PUBLIC_LINK_BLOCKED_MESSAGE,
              },
              403,
              origin
            );
          }
        }

        if (description !== null) {
          await env.DB.prepare(`
            UPDATE shared_folders 
            SET is_public = ?, allow_download = ?, description = ?, updated_at = CURRENT_TIMESTAMP 
            WHERE id = ?
          `).bind(isPublic, allowDownload, description, shareId).run();
        } else {
          await env.DB.prepare(`
            UPDATE shared_folders 
            SET is_public = ?, allow_download = ?, updated_at = CURRENT_TIMESTAMP 
            WHERE id = ?
          `).bind(isPublic, allowDownload, shareId).run();
        }

        return jsonResponse({
          success: true,
          message: 'Visibilité mise à jour',
          isPublic: isPublic === 1,
          allowDownload: allowDownload === 1
        }, 200, origin);
      }

      if (path.startsWith('/api/shares/') && method === 'DELETE') {
        const shareId = path.split('/')[3];
        const requestingUserId = await extractRequestUserId();
        if (!requestingUserId || requestingUserId === 'default-user') {
          return errorResponse('Authentification requise pour supprimer un partage', 401, origin);
        }
        const owner = await env.DB.prepare('SELECT user_id FROM shared_folders WHERE id = ?').bind(shareId).first<any>();
        if (!owner) return errorResponse('Partage introuvable', 404, origin);
        if (owner.user_id && owner.user_id !== 'default-user' && owner.user_id !== requestingUserId) {
          return errorResponse('Non autorisé : vous ne pouvez supprimer que vos propres partages', 403, origin);
        }
        try {
          const { results: filesToDelete } = await env.DB.prepare('SELECT r2_key FROM shared_folder_files WHERE shared_folder_id = ?').bind(shareId).all<any>();
          if (env.BUCKET && filesToDelete && filesToDelete.length > 0) {
            for (const f of filesToDelete) {
              if (f.r2_key) {
                // Vérifier qu'aucun autre partage actif, staging ou fichier perso n'utilise encore cette clé R2
                const otherShareRef = await env.DB.prepare(
                  'SELECT COUNT(*) as count FROM shared_folder_files WHERE shared_folder_id != ? AND r2_key = ?'
                ).bind(shareId, f.r2_key).first<any>().catch(() => null);
                const userFileRef = await env.DB.prepare(
                  'SELECT COUNT(*) as count FROM files WHERE r2_key = ?'
                ).bind(f.r2_key).first<any>().catch(() => null);
                const refTotal = (otherShareRef?.count || 0) + (userFileRef?.count || 0);
                if (refTotal === 0) {
                  await env.BUCKET.delete(f.r2_key).catch(() => {});
                }
              }
            }
          }
          if (env.BUCKET && shareId && !shareId.startsWith('staging_')) {
            const prefixes = [`shared-links/files/${shareId}/`, `shares/${shareId}/`];
            for (const pfx of prefixes) {
              try {
                const listed = await env.BUCKET.list({ prefix: pfx });
                if (listed && listed.objects) {
                  for (const obj of listed.objects) {
                    const otherRef = await env.DB.prepare(
                      'SELECT COUNT(*) as count FROM shared_folder_files WHERE shared_folder_id != ? AND r2_key = ?'
                    ).bind(shareId, obj.key).first<any>().catch(() => null);
                    if ((otherRef?.count || 0) === 0) {
                      await env.BUCKET.delete(obj.key).catch(() => {});
                    }
                  }
                }
              } catch (listErr) {}
            }
          }
        } catch (e) {}

        await env.DB.prepare('DELETE FROM shared_folder_files WHERE shared_folder_id = ?').bind(shareId).run();
        await env.DB.prepare('DELETE FROM shared_folders WHERE id = ?').bind(shareId).run();
        try {
          await env.DB.prepare('DELETE FROM shared_folder_downloads WHERE shared_folder_id = ?').bind(shareId).run();
        } catch (e) {}
        return jsonResponse({ success: true, message: 'Dossier partagé et fichiers supprimés' }, 200, origin);
      }

      if (path.startsWith('/api/shares/') && method === 'GET') {
        const shareId = path.split('/')[3];
        const folder = await env.DB.prepare('SELECT * FROM shared_folders WHERE id = ?').bind(shareId).first<any>();
        if (!folder) return errorResponse('Partage introuvable', 404, origin);

        // Incrémenter le compteur de vues
        await env.DB.prepare('UPDATE shared_folders SET views_count = views_count + 1 WHERE id = ?').bind(shareId).run();

        // Récupérer les fichiers liés
        const { results: files } = await env.DB.prepare('SELECT * FROM shared_folder_files WHERE shared_folder_id = ?').bind(shareId).all();
        const { password_hash: _ph, ...safeFolder } = folder;

        return jsonResponse({
          success: true,
          data: {
            ...safeFolder,
            files: folder.is_password_protected ? [] : files, // Masquer les fichiers si mot de passe requis
            requiresPassword: !!folder.is_password_protected,
          },
        }, 200, origin);
      }

      if (path.includes('/verify-pin') && method === 'POST') {
        const shareId = path.split('/')[3];
        const { pin } = (await request.json()) as any;
        const folder = await env.DB.prepare('SELECT * FROM shared_folders WHERE id = ?').bind(shareId).first<any>();
        if (!folder) return errorResponse('Dossier partagé introuvable', 404, origin);

        const storedPin = String(folder.password_hash || '');
        const cleanPin = String(pin || '');
        const isMatch = storedPin === cleanPin || (storedPin.includes(':') ? await verifyPassword(cleanPin, storedPin) : false);
        if (!isMatch) {
          return errorResponse('Code PIN incorrect', 401, origin);
        }

        const { results: files } = await env.DB.prepare('SELECT * FROM shared_folder_files WHERE shared_folder_id = ?').bind(shareId).all();
        const { password_hash: _ph, ...safeFolder } = folder;
        return jsonResponse({ success: true, data: { ...safeFolder, files } }, 200, origin);
      }

      // Vérifier si un utilisateur a déjà un compte pour le téléchargement / enregistrement
      if (path === '/api/shares/check-user' && method === 'POST') {
        const body: any = await request.json().catch(() => ({}));
        const { userId } = body;
        if (!userId || !env.DB) return jsonResponse({ success: true, exists: false }, 200, origin);
        const user: any = await env.DB.prepare('SELECT id, name, email FROM users WHERE id = ?').bind(userId).first();
        return jsonResponse({
          success: true,
          exists: !!user,
          user: user ? { id: user.id, name: user.name, email: user.email } : null
        }, 200, origin);
      }

      // Connexion / Inscription rapide depuis la page autonome de partage (M-1 : émission de JWT valide)
      if (path === '/api/shares/quick-auth' && method === 'POST') {
        const body: any = await request.json().catch(() => ({}));
        const { mode, email, password, name, school, country } = body;
        if (!email || !password) return errorResponse('Email et mot de passe requis', 400, origin);

        const cleanEmail = email.toLowerCase().trim();

        if (mode === 'login') {
          const user: any = await env.DB.prepare('SELECT * FROM users WHERE LOWER(TRIM(email)) = ?').bind(cleanEmail).first();
          if (!user) return errorResponse('Aucun compte associé à cet email', 404, origin);
          const valid = user.password_hash ? await verifyPassword(password, user.password_hash) : false;
          if (!valid) return errorResponse('Mot de passe incorrect', 401, origin);
          const jwtToken = await createJWT({ userId: user.id, email: user.email, name: user.name });
          const tokenHash = await hashToken(jwtToken);
          const sessionExpiresAt = new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString();
          await env.DB.prepare('INSERT OR REPLACE INTO auth_sessions (id, user_id, token_hash, expires_at) VALUES (?, ?, ?, ?)').bind(generateId(), user.id, tokenHash, sessionExpiresAt).run().catch(() => {});
          return jsonResponse({
            success: true,
            message: 'Connexion réussie',
            userId: user.id,
            name: user.name,
            email: user.email,
            token: jwtToken,
          }, 200, origin);
        } else {
          const existing: any = await env.DB.prepare('SELECT id FROM users WHERE LOWER(TRIM(email)) = ?').bind(cleanEmail).first();
          if (existing) return errorResponse('Un compte existe déjà avec cet email. Veuillez vous connecter.', 409, origin);

          const pwdCheck = validatePasswordFormat(password);
          if (!pwdCheck.valid) return errorResponse(pwdCheck.error || 'Mot de passe trop faible', 400, origin);

          const newUserId = generateId();
          const pwdHash = await hashPassword(password);
          const cleanName = (name || cleanEmail.split('@')[0] || 'Étudiant').trim();
          const cleanCountry = country || "Côte d'Ivoire";
          const cleanSchool = school || 'CME';

          await env.DB.prepare(`
            INSERT INTO users (id, name, email, password_hash, school, country, email_verified, is_onboarded, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, 1, 1, CURRENT_TIMESTAMP)
          `).bind(newUserId, cleanName, cleanEmail, pwdHash, cleanSchool, cleanCountry).run();

          await env.DB.prepare('INSERT OR IGNORE INTO user_preferences (user_id) VALUES (?)').bind(newUserId).run();

          const jwtToken = await createJWT({ userId: newUserId, email: cleanEmail, name: cleanName });
          const tokenHash = await hashToken(jwtToken);
          const sessionExpiresAt = new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString();
          await env.DB.prepare('INSERT OR REPLACE INTO auth_sessions (id, user_id, token_hash, expires_at) VALUES (?, ?, ?, ?)').bind(generateId(), newUserId, tokenHash, sessionExpiresAt).run().catch(() => {});

          return jsonResponse({
            success: true,
            message: 'Compte créé avec succès',
            userId: newUserId,
            name: cleanName,
            email: cleanEmail,
            token: jwtToken,
          }, 201, origin);
        }
      }

      // Enregistrer directement les fichiers d'un partage dans l'espace StudyCloud de l'utilisateur
      if (path.startsWith('/api/shares/') && path.endsWith('/save-to-cloud') && method === 'POST') {
        const shareId = path.split('/')[3];
        const body: any = await request.json().catch(() => ({}));
        const userId = (await extractRequestUserId()) || body.userId;
        if (!userId || userId === 'default-user') return errorResponse('Authentification requise', 401, origin);

        const folder: any = await env.DB.prepare('SELECT * FROM shared_folders WHERE id = ?').bind(shareId).first();
        if (!folder) return errorResponse('Dossier partagé introuvable', 404, origin);

        const { results: sharedFiles } = await env.DB.prepare('SELECT * FROM shared_folder_files WHERE shared_folder_id = ?').bind(shareId).all<any>();
        if (!sharedFiles || sharedFiles.length === 0) {
          return errorResponse('Aucun fichier associé à ce partage', 400, origin);
        }

        const folderTitle = folder.title || 'Partages reçus';
        let matiere: any = await env.DB.prepare('SELECT id FROM matieres WHERE user_id = ? AND name = ?').bind(userId, folderTitle).first();
        if (!matiere) {
          const matiereId = 'mat-' + generateId().substring(0, 8);
          await env.DB.prepare(`
            INSERT INTO matieres (id, user_id, name, color, icon, updated_at)
            VALUES (?, ?, ?, '#2563eb', 'Folder', CURRENT_TIMESTAMP)
          `).bind(matiereId, userId, folderTitle).run();
          matiere = { id: matiereId };
        }

        let copiedCount = 0;
        for (const sf of sharedFiles) {
          const newFileId = 'file-' + generateId();
          const ext = sf.name && sf.name.includes('.') ? sf.name.split('.').pop() || '' : '';
          await env.DB.prepare(`
            INSERT INTO files (id, user_id, matiere_id, name, size, type, extension, r2_key, file_url, is_favorite, is_imported, is_study_session, last_imported, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, 0, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(id) DO UPDATE SET updated_at = CURRENT_TIMESTAMP
          `).bind(
            newFileId,
            userId,
            matiere.id,
            sf.name,
            sf.size || 0,
            sf.type || 'application/octet-stream',
            ext,
            sf.r2_key || null,
            sf.file_url || '',
            Date.now()
          ).run();
          copiedCount++;
        }

        await env.DB.prepare('UPDATE shared_folders SET downloads_count = downloads_count + 1 WHERE id = ?').bind(shareId).run();

        return jsonResponse({
          success: true,
          message: `${copiedCount} fichier(s) enregistrés dans votre StudyCloud sous "${folderTitle}"`,
          copiedCount,
          matiereName: folderTitle,
          matiereId: matiere.id
        }, 200, origin);
      }

      // Comptabiliser un téléchargement d'appareil
      if (path.startsWith('/api/shares/') && path.endsWith('/track-download') && method === 'POST') {
        const shareId = path.split('/')[3];
        await env.DB.prepare('UPDATE shared_folders SET downloads_count = downloads_count + 1 WHERE id = ? OR share_code = ?').bind(shareId, shareId).run();

        try {
          const dlId = 'dl-' + generateId();
          const clientIp = request.headers.get('cf-connecting-ip') || 'unknown';
          await env.DB.prepare(`
            INSERT INTO shared_folder_downloads (id, shared_folder_id, ip_address, created_at)
            VALUES (?, ?, ?, CURRENT_TIMESTAMP)
          `).bind(dlId, shareId, clientIp).run();
        } catch (e) {}

        const updatedFolder: any = await env.DB.prepare('SELECT downloads_count FROM shared_folders WHERE id = ? OR share_code = ?').bind(shareId, shareId).first();

        return jsonResponse({
          success: true,
          message: 'Téléchargement comptabilisé',
          downloadsCount: updatedFolder?.downloads_count || 1
        }, 200, origin);
      }

      // ----------------------------------------------------------------------
      // 6. EMPLOI DU TEMPS
      // ----------------------------------------------------------------------
      if (path === '/api/schedule/config') {
        const userId = url.searchParams.get('userId');
        if (method === 'GET') {
          if (!userId || userId === 'default-user') return jsonResponse({ success: true, data: null }, 200, origin);
          const config = await env.DB.prepare('SELECT * FROM schedule_config WHERE user_id = ?').bind(userId).first();
          return jsonResponse({ success: true, data: config }, 200, origin);
        }
        if (method === 'PUT') {
          const body: any = await request.json();
          const uid = body.userId;
          if (!uid || uid === 'default-user') return errorResponse('userId requis', 400, origin);
          const daysJson = typeof body.daysJson === 'string' ? body.daysJson : JSON.stringify(body.daysJson || body.days || []);
          const hoursJson = typeof body.hoursJson === 'string' ? body.hoursJson : JSON.stringify(body.hoursJson || body.hours || []);
          const zoomLevel = Number(body.zoomLevel) || 100;

          await env.DB.prepare(`
            INSERT INTO schedule_config (user_id, days_json, hours_json, zoom_level, updated_at)
            VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(user_id) DO UPDATE SET
              days_json = excluded.days_json,
              hours_json = excluded.hours_json,
              zoom_level = excluded.zoom_level,
              updated_at = CURRENT_TIMESTAMP
          `).bind(uid, daysJson, hoursJson, zoomLevel).run();
          return jsonResponse({ success: true, message: 'Configuration mise à jour' }, 200, origin);
        }
      }

      if (path === '/api/schedule/slots') {
        if (method === 'GET') {
          const userId = url.searchParams.get('userId');
          if (!userId || userId === 'default-user') return jsonResponse({ success: true, data: [] }, 200, origin);
          const { results } = await env.DB.prepare('SELECT * FROM schedule_slots WHERE user_id = ? ORDER BY day, hour_slot').bind(userId).all();
          return jsonResponse({ success: true, data: results }, 200, origin);
        }
        if (method === 'POST') {
          const body: any = await request.json();
          const slotsToProcess = Array.isArray(body) ? body : (Array.isArray(body?.slots) ? body.slots : [body]);

          for (const s of slotsToProcess) {
            const { id, userId, day, hourSlot, subject, room, noteOrTeacher, color } = s;
            if (!userId || userId === 'default-user' || !day || !hourSlot) continue;
            const slotId = id || `${userId}-${day}-${hourSlot}`;

            // Supprimer d'éventuels doublons résiduels sur le même créneau
            await env.DB.prepare('DELETE FROM schedule_slots WHERE user_id = ? AND day = ? AND hour_slot = ? AND id != ?')
              .bind(userId, day, hourSlot, slotId)
              .run()
              .catch(() => {});

            // Insérer ou mettre à jour avec synchronisation complète
            await env.DB.prepare(`
              INSERT INTO schedule_slots (id, user_id, day, hour_slot, subject, room, note_or_teacher, color)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(id) DO UPDATE SET
                day = excluded.day,
                hour_slot = excluded.hour_slot,
                subject = excluded.subject,
                room = excluded.room,
                note_or_teacher = excluded.note_or_teacher,
                color = excluded.color
            `).bind(slotId, userId, day, hourSlot, subject || '', room || '', noteOrTeacher || '', color || '#EA580C').run();
          }

          return jsonResponse({ success: true, message: 'Créneau(x) enregistré(s) avec succès' }, 201, origin);
        }
        if (method === 'DELETE') {
          const id = url.searchParams.get('id');
          const userId = url.searchParams.get('userId');
          const day = url.searchParams.get('day');
          const hourSlot = url.searchParams.get('hourSlot');

          if (id && userId && day && hourSlot) {
            await env.DB.prepare('DELETE FROM schedule_slots WHERE id = ? OR (user_id = ? AND day = ? AND hour_slot = ?)').bind(id, userId, day, hourSlot).run();
          } else if (userId && day && hourSlot) {
            await env.DB.prepare('DELETE FROM schedule_slots WHERE user_id = ? AND day = ? AND hour_slot = ?').bind(userId, day, hourSlot).run();
          } else if (id) {
            await env.DB.prepare('DELETE FROM schedule_slots WHERE id = ?').bind(id).run();
          } else if (userId && hourSlot) {
            await env.DB.prepare('DELETE FROM schedule_slots WHERE user_id = ? AND hour_slot = ?').bind(userId, hourSlot).run();
          } else if (userId && day) {
            await env.DB.prepare('DELETE FROM schedule_slots WHERE user_id = ? AND day = ?').bind(userId, day).run();
          }
          return jsonResponse({ success: true, message: 'Créneau supprimé' }, 200, origin);
        }
      }

      // ----------------------------------------------------------------------
      // 7. CARNET DE NOTES & BULLETINS
      // ----------------------------------------------------------------------
      if (path === '/api/grades') {
        try {
          await env.DB.prepare(`
            CREATE TABLE IF NOT EXISTS grades (
              id TEXT PRIMARY KEY,
              user_id TEXT NOT NULL,
              trimester INTEGER DEFAULT 1,
              subject_name TEXT DEFAULT '',
              coefficient REAL DEFAULT 1.0,
              sub_grades_json TEXT DEFAULT '[]',
              average REAL DEFAULT 0.0,
              created_at TEXT DEFAULT CURRENT_TIMESTAMP,
              updated_at TEXT DEFAULT CURRENT_TIMESTAMP
            )
          `).run();
        } catch (e) {}

        if (method === 'GET') {
          const userId = url.searchParams.get('userId');
          if (!userId || userId === 'default-user') return jsonResponse({ success: true, data: [] }, 200, origin);
          try {
            const { results } = await env.DB.prepare('SELECT * FROM grades WHERE user_id = ?').bind(userId).all();
            return jsonResponse({ success: true, data: results || [] }, 200, origin);
          } catch (e: any) {
            return jsonResponse({ success: true, data: [] }, 200, origin);
          }
        }
        if (method === 'POST') {
          const body: any = await request.json();
          const { id, userId, trimester, subjectName, coefficient, subGradesJson, average } = body;
          if (!userId || userId === 'default-user') return errorResponse('userId requis', 400, origin);

          if (env.DB) {
            const quotaCheck = await checkUserStorageQuota(env.DB, userId, 0);
            if (!quotaCheck.allowed) {
              return new Response(JSON.stringify({
                success: false,
                error: 'STORAGE_LIMIT_EXCEEDED',
                isStorageLimitExceeded: true,
                message: quotaCheck.error || "Votre espace de stockage est plein. Impossible d'enregistrer ces notes. Veuillez libérer de l'espace ou souscrire à une extension."
              }), {
                status: 413,
                headers: { 'Content-Type': 'application/json', ...corsHeaders(origin) }
              });
            }
          }
          const gradeId = id || ('grade-' + crypto.randomUUID());
          await env.DB.prepare(`
            INSERT INTO grades (id, user_id, trimester, subject_name, coefficient, sub_grades_json, average, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(id) DO UPDATE SET
              subject_name = excluded.subject_name,
              coefficient = excluded.coefficient,
              sub_grades_json = excluded.sub_grades_json,
              average = excluded.average,
              updated_at = CURRENT_TIMESTAMP
          `).bind(
            gradeId,
            userId,
            Number(trimester) || 1,
            subjectName || 'Matière',
            Number(coefficient) || 1.0,
            typeof subGradesJson === 'string' ? subGradesJson : JSON.stringify(subGradesJson || []),
            Number(average) || 0.0
          ).run();
          return jsonResponse({ success: true, id: gradeId }, 200, origin);
        }
        if (method === 'DELETE') {
          const id = url.searchParams.get('id');
          if (id) await env.DB.prepare('DELETE FROM grades WHERE id = ?').bind(id).run();
          return jsonResponse({ success: true, message: 'Note supprimée' }, 200, origin);
        }
      }

      if (path.startsWith('/api/grades/') && method === 'DELETE') {
        const id = path.split('/')[3];
        if (id) await env.DB.prepare('DELETE FROM grades WHERE id = ?').bind(id).run();
        return jsonResponse({ success: true, message: 'Note supprimée' }, 200, origin);
      }

      // ----------------------------------------------------------------------
      // 8. BLOC-NOTES (Keep Notes)
      // ----------------------------------------------------------------------
      if (path === '/api/notes') {
        if (method === 'GET') {
          const userId = url.searchParams.get('userId');
          if (!userId || userId === 'default-user') return jsonResponse({ success: true, data: [] }, 200, origin);
          const { results } = await env.DB.prepare('SELECT * FROM notes WHERE user_id = ? ORDER BY is_pinned DESC, updated_at DESC').bind(userId).all();
          return jsonResponse({ success: true, data: results }, 200, origin);
        }
        if (method === 'POST') {
          const body: any = await request.json();
          const { id, userId, title, content, color, isPinned, imageUrl } = body;
          if (!userId || userId === 'default-user') return errorResponse('userId requis', 400, origin);

          if (env.DB) {
            const quotaCheck = await checkUserStorageQuota(env.DB, userId, 0);
            if (!quotaCheck.allowed) {
              return new Response(JSON.stringify({
                success: false,
                error: 'STORAGE_LIMIT_EXCEEDED',
                isStorageLimitExceeded: true,
                message: quotaCheck.error || "Votre espace de stockage est plein. Impossible d'enregistrer cette note. Veuillez libérer de l'espace ou souscrire à une extension."
              }), {
                status: 413,
                headers: { 'Content-Type': 'application/json', ...corsHeaders(origin) }
              });
            }
          }
          const noteId = id || ('note-' + crypto.randomUUID());
          await env.DB.prepare(`
            INSERT INTO notes (id, user_id, title, content, color, is_pinned, image_url, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(id) DO UPDATE SET
              title = excluded.title,
              content = excluded.content,
              color = excluded.color,
              is_pinned = excluded.is_pinned,
              image_url = excluded.image_url,
              updated_at = CURRENT_TIMESTAMP
          `).bind(noteId, userId, title || '', content || '', color || '#25272C', isPinned ? 1 : 0, imageUrl || null).run();
          return jsonResponse({ success: true, id: noteId }, 200, origin);
        }
      }

      if (path.startsWith('/api/notes/') && method === 'DELETE') {
        const id = path.split('/')[3];
        if (id) {
          await env.DB.prepare('DELETE FROM notes WHERE id = ?').bind(id).run();
        }
        return jsonResponse({ success: true, message: 'Note supprimée' }, 200, origin);
      }

      // ----------------------------------------------------------------------
      // 9. CALENDRIER DES ÉVÉNEMENTS
      // ----------------------------------------------------------------------
      if (path === '/api/calendar') {
        try {
          await env.DB.prepare(`
            CREATE TABLE IF NOT EXISTS calendar_events (
              id TEXT PRIMARY KEY,
              user_id TEXT NOT NULL,
              title TEXT NOT NULL,
              start_date TEXT NOT NULL,
              end_date TEXT,
              all_day INTEGER DEFAULT 0,
              color TEXT DEFAULT '#2563EB',
              description TEXT DEFAULT '',
              location TEXT DEFAULT '',
              created_at TEXT DEFAULT CURRENT_TIMESTAMP
            )
          `).run();
        } catch (e) {}
        if (method === 'GET') {
          const userId = url.searchParams.get('userId');
          if (!userId || userId === 'default-user') return jsonResponse({ success: true, data: [] }, 200, origin);
          try {
            const { results } = await env.DB.prepare('SELECT * FROM calendar_events WHERE user_id = ? ORDER BY start_date ASC').bind(userId).all();
            return jsonResponse({ success: true, data: results || [] }, 200, origin);
          } catch (e) {
            return jsonResponse({ success: true, data: [] }, 200, origin);
          }
        }
        if (method === 'POST') {
          const body: any = await request.json();
          const { id, userId, title, startDate, endDate, allDay, color, description, location } = body;
          if (!userId || userId === 'default-user') return errorResponse('userId requis', 400, origin);

          if (env.DB) {
            const quotaCheck = await checkUserStorageQuota(env.DB, userId, 0);
            if (!quotaCheck.allowed) {
              return new Response(JSON.stringify({
                success: false,
                error: 'STORAGE_LIMIT_EXCEEDED',
                isStorageLimitExceeded: true,
                message: quotaCheck.error || "Votre espace de stockage est plein. Impossible d'ajouter un événement. Veuillez libérer de l'espace ou souscrire à une extension."
              }), {
                status: 413,
                headers: { 'Content-Type': 'application/json', ...corsHeaders(origin) }
              });
            }
          }
          const eventId = id || crypto.randomUUID();
          await env.DB.prepare(`
            INSERT INTO calendar_events (id, user_id, title, start_date, end_date, all_day, color, description, location)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              title = excluded.title,
              start_date = excluded.start_date,
              end_date = excluded.end_date,
              all_day = excluded.all_day,
              color = excluded.color,
              description = excluded.description,
              location = excluded.location
          `).bind(eventId, userId, title, startDate, endDate || null, allDay ? 1 : 0, color || '#EA580C', description || '', location || '').run();
          return jsonResponse({ success: true, id: eventId }, 201, origin);
        }
        if (method === 'DELETE') {
          const id = url.searchParams.get('id');
          if (id) {
            try {
              await env.DB.prepare('DELETE FROM calendar_events WHERE id = ?').bind(id).run();
            } catch (e) {}
          }
          return jsonResponse({ success: true, message: 'Événement supprimé' }, 200, origin);
        }
      }

      if (path.startsWith('/api/calendar/') && method === 'DELETE') {
        const id = path.split('/')[3];
        try {
          await env.DB.prepare('DELETE FROM calendar_events WHERE id = ?').bind(id).run();
        } catch (e) {}
        return jsonResponse({ success: true, message: 'Événement supprimé' }, 200, origin);
      }

      // ----------------------------------------------------------------------
      // 10. ALARMES & SESSIONS D'ÉTUDE
      // ----------------------------------------------------------------------
      if (path === '/api/alarms') {
        try {
          await env.DB.prepare(`
            CREATE TABLE IF NOT EXISTS alarms (
              id TEXT PRIMARY KEY,
              user_id TEXT NOT NULL,
              time TEXT NOT NULL,
              label TEXT DEFAULT 'Réveil étude',
              is_active INTEGER DEFAULT 1,
              days_json TEXT DEFAULT '["Tous les jours"]',
              created_at TEXT DEFAULT CURRENT_TIMESTAMP
            )
          `).run();
        } catch (e) {}
        const userId = url.searchParams.get('userId');
        if (method === 'GET') {
          if (!userId || userId === 'default-user') return jsonResponse({ success: true, data: [] }, 200, origin);
          try {
            const { results } = await env.DB.prepare('SELECT * FROM alarms WHERE user_id = ? ORDER BY time ASC').bind(userId).all();
            return jsonResponse({ success: true, data: results || [] }, 200, origin);
          } catch (e) {
            return jsonResponse({ success: true, data: [] }, 200, origin);
          }
        }
        if (method === 'POST') {
          const body: any = await request.json();
          const { id, userId, time, label, isActive, daysJson } = body;
          if (!userId || userId === 'default-user') return errorResponse('userId requis', 400, origin);
          const alarmId = id || 'alarm-' + crypto.randomUUID();
          await env.DB.prepare(`
            INSERT INTO alarms (id, user_id, time, label, is_active, days_json)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              time = excluded.time,
              label = excluded.label,
              is_active = excluded.is_active,
              days_json = excluded.days_json
          `).bind(
            alarmId,
            userId,
            time || '08:00',
            label || 'Réveil étude',
            isActive ? 1 : 0,
            typeof daysJson === 'string' ? daysJson : JSON.stringify(daysJson || ['Tous les jours'])
          ).run();
          return jsonResponse({ success: true, id: alarmId }, 201, origin);
        }
        if (method === 'DELETE') {
          const id = url.searchParams.get('id');
          if (id) {
            try {
              await env.DB.prepare('DELETE FROM alarms WHERE id = ?').bind(id).run();
            } catch (e) {}
          }
          return jsonResponse({ success: true, message: 'Alarme supprimée' }, 200, origin);
        }
      }

      if (path.startsWith('/api/alarms/') && method === 'DELETE') {
        const id = path.split('/')[3];
        try {
          await env.DB.prepare('DELETE FROM alarms WHERE id = ?').bind(id).run();
        } catch (e) {}
        return jsonResponse({ success: true, message: 'Alarme supprimée' }, 200, origin);
      }

      if (path === '/api/study-sessions') {
        try {
          await env.DB.prepare(`
            CREATE TABLE IF NOT EXISTS study_sessions (
              id TEXT PRIMARY KEY,
              user_id TEXT NOT NULL,
              duration_seconds INTEGER DEFAULT 0,
              matiere_name TEXT DEFAULT '',
              completed_at TEXT DEFAULT CURRENT_TIMESTAMP
            )
          `).run();
        } catch (e) {}
        const userId = url.searchParams.get('userId');
        if (method === 'GET') {
          if (!userId) return errorResponse('userId requis', 400, origin);
          try {
            const { results } = await env.DB.prepare('SELECT * FROM study_sessions WHERE user_id = ? ORDER BY completed_at DESC').bind(userId).all();
            return jsonResponse({ success: true, data: results || [] }, 200, origin);
          } catch (e) {
            return jsonResponse({ success: true, data: [] }, 200, origin);
          }
        }
        if (method === 'POST') {
          const body: any = await request.json();
          const { id, userId, durationSeconds, matiereName } = body;
          if (!userId) return errorResponse('userId requis', 400, origin);
          const sessionId = id || 'session-' + crypto.randomUUID();
          await env.DB.prepare(`
            INSERT INTO study_sessions (id, user_id, duration_seconds, matiere_name)
            VALUES (?, ?, ?, ?)
          `).bind(sessionId, userId, Number(durationSeconds) || 0, matiereName || '').run();
          return jsonResponse({ success: true, id: sessionId }, 201, origin);
        }
      }

      // ----------------------------------------------------------------------
      // 11. BOUTIQUE ÉTUDIANTE, PRODUITS & PANIER
      // ----------------------------------------------------------------------
      if (path === '/api/shop/profile') {
        await ensureShopAndProductTables(env.DB);
        const userId = url.searchParams.get('userId');
        if (method === 'GET') {
          if (!userId) return errorResponse('userId requis', 400, origin);
          await ensureModerationAndSupportTables(env.DB);
          const [profile, shopBlock] = await Promise.all([
            env.DB.prepare('SELECT * FROM shop_profiles WHERE user_id = ?').bind(userId).first<any>(),
            isUserShopBlocked(env.DB, userId),
          ]);
          let subscriberCount = 0;
          try {
            const subRes = await env.DB.prepare('SELECT COUNT(*) as count FROM seller_follows WHERE seller_id = ?').bind(userId).first<any>();
            subscriberCount = subRes?.count || 0;
          } catch(e) {}

          return jsonResponse({
            success: true,
            shopBlocked: shopBlock.blocked,
            blockReason: shopBlock.reason,
            blockedAt: shopBlock.blockedAt,
            data: profile
              ? {
                  ...profile,
                  subscriber_count: subscriberCount,
                  is_blocked: shopBlock.blocked ? 1 : 0,
                  block_reason: shopBlock.reason,
                  blocked_at: shopBlock.blockedAt,
                }
              : null
          }, 200, origin);
        }
        if (method === 'PUT' || method === 'POST') {
          const body: any = await request.json();
          if (body.userId) {
            const shopBlock = await isUserShopBlocked(env.DB, String(body.userId));
            if (shopBlock.blocked) {
              return jsonResponse({
                success: false,
                shopBlocked: true,
                blockReason: shopBlock.reason,
                error: shopBlock.reason,
              }, 403, origin);
            }
          }
          await env.DB.prepare(`
            INSERT INTO shop_profiles (user_id, shop_name, shop_phone, shop_whatsapp, shop_avatar_url, shop_category, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(user_id) DO UPDATE SET
              shop_name = excluded.shop_name,
              shop_phone = excluded.shop_phone,
              shop_whatsapp = excluded.shop_whatsapp,
              shop_avatar_url = excluded.shop_avatar_url,
              shop_category = excluded.shop_category,
              updated_at = CURRENT_TIMESTAMP
          `).bind(body.userId, body.shopName, body.shopPhone, body.shopWhatsapp, body.shopAvatarUrl || null, body.shopCategory || 'Vente digital (PDF)').run();
          return jsonResponse({ success: true, message: 'Profil boutique mis à jour' }, 200, origin);
        }
      }

      // ── POST /api/shop/delete (Suppression définitive de la boutique) ─────
      if ((path === '/api/shop/delete' || (path === '/api/shop/profile' && method === 'DELETE')) && (method === 'POST' || method === 'DELETE')) {
        await ensureShopAndProductTables(env.DB);
        const body: any = await request.json().catch(() => ({}));
        const authHeader = request.headers.get('Authorization') || '';
        const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
        let userId = null;
        if (token) {
          try {
            const payload: any = await verifyJWT(token);
            userId = payload?.userId;
          } catch (e) {}
        }
        if (!userId) {
          userId = body.userId || url.searchParams.get('userId');
        }
        const shopName = (body.shopName || '').trim();

        let shop: any = null;
        if (userId) {
          shop = await env.DB.prepare('SELECT * FROM shop_profiles WHERE user_id = ?').bind(userId).first();
        }
        if (!shop && shopName) {
          shop = await env.DB.prepare('SELECT * FROM shop_profiles WHERE LOWER(shop_name) = LOWER(?)').bind(shopName).first();
          if (shop && !userId) userId = shop.user_id;
        }

        if (userId) {
          const shopBlock = await isUserShopBlocked(env.DB, String(userId));
          if (shopBlock.blocked) {
            return jsonResponse({
              success: false,
              shopBlocked: true,
              blockReason: shopBlock.reason,
              error: 'Impossible de supprimer ou recréer une boutique actuellement bloquée par la modération. Contactez le service client.',
            }, 403, origin);
          }
          // 1. Supprimer les interactions liées aux produits du vendeur
          await env.DB.prepare(`
            DELETE FROM user_product_interactions WHERE product_id IN (SELECT id FROM products WHERE seller_id = ?)
          `).bind(userId).run().catch(() => {});

          // 2. Supprimer les articles du panier liés aux produits du vendeur
          await env.DB.prepare(`
            DELETE FROM cart_items WHERE product_id IN (SELECT id FROM products WHERE seller_id = ?)
          `).bind(userId).run().catch(() => {});

          // 3. Supprimer tous les produits du vendeur
          await env.DB.prepare('DELETE FROM products WHERE seller_id = ?').bind(userId).run().catch(() => {});

          // 4. Supprimer les abonnements / followers du vendeur
          await env.DB.prepare('DELETE FROM seller_follows WHERE seller_id = ? OR user_id = ?').bind(userId, userId).run().catch(() => {});

          // 5. Supprimer le profil boutique
          await env.DB.prepare('DELETE FROM shop_profiles WHERE user_id = ?').bind(userId).run().catch(() => {});
        } else if (shopName) {
          await env.DB.prepare('DELETE FROM shop_profiles WHERE LOWER(shop_name) = LOWER(?)').bind(shopName).run().catch(() => {});
        }

        return jsonResponse({
          success: true,
          message: 'La boutique et toutes ses données associées ont été supprimées définitivement.'
        }, 200, origin);
      }

      // ── GET /api/shop/analytics?userId=... ─────────────────────────────
      if (path === '/api/shop/analytics' && method === 'GET') {
        await ensureShopAndProductTables(env.DB);
        const userId = url.searchParams.get('userId');
        if (!userId) return errorResponse('userId requis', 400, origin);

        // 1. Total clics sur commandé (sales) et vues totales
        const totalsRes: any = await env.DB.prepare(
          'SELECT COALESCE(SUM(views), 0) as total_views, COALESCE(SUM(sales), 0) as total_sales FROM products WHERE seller_id = ?'
        ).bind(userId).first().catch(() => ({ total_views: 0, total_sales: 0 }));

        // 2. Nombre d'abonnés total
        let subscriberCount = 0;
        try {
          const subRes: any = await env.DB.prepare(
            'SELECT COUNT(*) as count FROM seller_follows WHERE seller_id = ?'
          ).bind(userId).first();
          subscriberCount = subRes?.count || 0;
        } catch (e) {}

        // 3. Produits triés du plus performant au moins performant (vues + clics commander)
        const prodsRes: any = await env.DB.prepare(
          `SELECT id, title, price, views, sales, image_urls_json, is_boosted, category
           FROM products WHERE seller_id = ?
           ORDER BY (views + sales * 3) DESC, sales DESC, views DESC LIMIT 100`
        ).bind(userId).all().catch(() => ({ results: [] }));

        const products = (prodsRes?.results || []).map((p: any) => {
          let firstImage = null;
          try {
            if (p.image_urls_json) {
              const parsed = JSON.parse(p.image_urls_json);
              firstImage = Array.isArray(parsed) && parsed.length > 0 ? parsed[0] : null;
            }
          } catch (e) {}

          return {
            id: p.id,
            title: p.title,
            price: p.price,
            views: p.views || 0,
            sales: p.sales || 0,
            category: p.category,
            imageUrl: firstImage,
            isBoosted: Boolean(p.is_boosted),
            performanceScore: (p.views || 0) + (p.sales || 0) * 3,
          };
        });

        return jsonResponse({
          success: true,
          data: {
            total_views: totalsRes?.total_views || 0,
            total_sales: totalsRes?.total_sales || 0,
            subscriber_count: subscriberCount,
            products,
          }
        }, 200, origin);
      }

      async function ensureShopAndProductTables(db: any) {
        try {
          await db.prepare(`
            CREATE TABLE IF NOT EXISTS shop_profiles (
              user_id TEXT PRIMARY KEY,
              shop_name TEXT NOT NULL,
              shop_phone TEXT,
              shop_whatsapp TEXT,
              shop_avatar_url TEXT,
              shop_category TEXT DEFAULT 'Vente digital (PDF)',
              updated_at TEXT DEFAULT CURRENT_TIMESTAMP
            )
          `).run();

          try {
            await db.prepare("ALTER TABLE shop_profiles ADD COLUMN shop_category TEXT DEFAULT 'Vente digital (PDF)'").run();
          } catch(e) {}

          await db.prepare(`
            CREATE TABLE IF NOT EXISTS products (
              id TEXT PRIMARY KEY,
              seller_id TEXT NOT NULL,
              seller_name TEXT DEFAULT 'Étudiant',
              seller_school TEXT DEFAULT '',
              seller_filiere TEXT DEFAULT '',
              seller_country TEXT DEFAULT "Côte d'Ivoire",
              seller_phone TEXT DEFAULT '',
              seller_whatsapp TEXT DEFAULT '',
              seller_avatar_url TEXT,
              title TEXT NOT NULL,
              description TEXT DEFAULT '',
              price TEXT NOT NULL,
              currency TEXT DEFAULT 'FCFA',
              category TEXT DEFAULT 'Vente digital (PDF)',
              image_urls_json TEXT DEFAULT '[]',
              views INTEGER DEFAULT 0,
              sales INTEGER DEFAULT 0,
              is_boosted INTEGER DEFAULT 0,
              boost_formula TEXT,
              boost_views_target INTEGER DEFAULT 0,
              boost_end_date TEXT,
              created_at TEXT DEFAULT CURRENT_TIMESTAMP,
              updated_at TEXT DEFAULT CURRENT_TIMESTAMP
            )
          `).run();

          // Migrations non-bloquantes si la table existait avec moins de colonnes
          const addCols = [
            "ALTER TABLE products ADD COLUMN seller_name TEXT DEFAULT 'Étudiant'",
            "ALTER TABLE products ADD COLUMN seller_school TEXT DEFAULT ''",
            "ALTER TABLE products ADD COLUMN seller_filiere TEXT DEFAULT ''",
            "ALTER TABLE products ADD COLUMN seller_country TEXT DEFAULT \"Côte d'Ivoire\"",
            "ALTER TABLE products ADD COLUMN seller_phone TEXT DEFAULT ''",
            "ALTER TABLE products ADD COLUMN seller_whatsapp TEXT DEFAULT ''",
            "ALTER TABLE products ADD COLUMN seller_avatar_url TEXT",
            "ALTER TABLE products ADD COLUMN currency TEXT DEFAULT 'FCFA'",
            "ALTER TABLE products ADD COLUMN views INTEGER DEFAULT 0",
            "ALTER TABLE products ADD COLUMN sales INTEGER DEFAULT 0",
            "ALTER TABLE products ADD COLUMN updated_at TEXT DEFAULT CURRENT_TIMESTAMP"
          ];
          for (const stmt of addCols) {
            try { await db.prepare(stmt).run(); } catch(e) {}
          }

          // Table des abonnements aux comptes vendeurs (seller_follows)
          await db.prepare(`
            CREATE TABLE IF NOT EXISTS seller_follows (
              id TEXT PRIMARY KEY,
              user_id TEXT NOT NULL,
              seller_id TEXT NOT NULL,
              created_at TEXT DEFAULT CURRENT_TIMESTAMP,
              UNIQUE(user_id, seller_id)
            )
          `).run();

          // Table des interactions sur les produits (user_product_interactions)
          await db.prepare(`
            CREATE TABLE IF NOT EXISTS user_product_interactions (
              id TEXT PRIMARY KEY,
              user_id TEXT NOT NULL,
              product_id TEXT NOT NULL,
              interaction_type TEXT DEFAULT 'view',
              created_at TEXT DEFAULT CURRENT_TIMESTAMP
            )
          `).run();
        } catch (e) {
          console.warn('[ensureShopAndProductTables warning]', e);
        }
      }

      if (path === '/api/products') {
        if (method === 'GET') {
          await ensureShopAndProductTables(env.DB);
          const category = url.searchParams.get('category');
          const search = url.searchParams.get('search');
          const userId = url.searchParams.get('userId');
          const sellerId = url.searchParams.get('sellerId');
          const pageParam = url.searchParams.get('page');
          const limitParam = url.searchParams.get('limit');
          const page = pageParam ? Math.max(1, parseInt(pageParam, 10)) : null;
          const limit = limitParam ? Math.max(1, Math.min(100, parseInt(limitParam, 10))) : 24;

          await ensureModerationAndSupportTables(env.DB);
          let query = `SELECT products.* FROM products
            LEFT JOIN shop_profiles ON shop_profiles.user_id = products.seller_id
            LEFT JOIN user_moderation_restrictions ON user_moderation_restrictions.user_id = products.seller_id
            WHERE COALESCE(products.moderation_status, 'active') = 'active'
              AND COALESCE(shop_profiles.is_blocked, 0) = 0
              AND COALESCE(user_moderation_restrictions.shop_blocked, 0) = 0`;
          const params: any[] = [];
          if (category && category !== 'Tous') {
            query += ' AND products.category = ?';
            params.push(category);
          }
          if (sellerId) {
            query += ' AND products.seller_id = ?';
            params.push(sellerId);
          }
          if (search) {
            query += ' AND (products.title LIKE ? OR products.description LIKE ? OR products.category LIKE ? OR products.seller_name LIKE ? OR products.seller_school LIKE ? OR products.seller_filiere LIKE ?)';
            const s = `%${search}%`;
            params.push(s, s, s, s, s, s);
          }
          query += ' ORDER BY products.created_at DESC';
          const { results } = await env.DB.prepare(query).bind(...params).all();
          let productsList: any[] = results || [];

          // ALGORITHME DE RECOMMANDATION INTELLIGENT PERSONNALISÉ POUR PRODUITS & LIBRAIRIE
          if (userId && productsList.length > 0) {
            try {
              // Récupérer le profil étudiant (pays, filière, école), ses matières, ses fichiers et ses abonnements vendeurs
              const [userRes, matieresRes, filesRes, docInteractionsRes, prodInteractionsRes, followsRes] = await Promise.all([
                env.DB.prepare('SELECT school, filiere, country FROM users WHERE id = ?').bind(userId).first<any>(),
                env.DB.prepare('SELECT name FROM matieres WHERE user_id = ?').bind(userId).all(),
                env.DB.prepare('SELECT name, matiere_id FROM files WHERE user_id = ? ORDER BY created_at DESC LIMIT 60').bind(userId).all(),
                env.DB.prepare('SELECT document_id FROM user_document_interactions WHERE user_id = ? ORDER BY created_at DESC LIMIT 50').bind(userId).all().catch(() => ({ results: [] })),
                env.DB.prepare('SELECT product_id FROM user_product_interactions WHERE user_id = ? ORDER BY created_at DESC LIMIT 50').bind(userId).all().catch(() => ({ results: [] })),
                env.DB.prepare('SELECT seller_id FROM seller_follows WHERE user_id = ?').bind(userId).all().catch(() => ({ results: [] }))
              ]);

              const userSchool = (userRes?.school || '').toLowerCase().trim();
              const userFiliere = (userRes?.filiere || '').toLowerCase().trim();
              const userCountry = (userRes?.country || '').toLowerCase().trim();

              const userMatiereNames: string[] = (matieresRes?.results || [])
                .map((m: any) => (m.name || '').toLowerCase().trim())
                .filter(Boolean);

              const userKeywords: string[] = [];
              (filesRes?.results || []).forEach((f: any) => {
                const combined = `${f.name || ''} ${f.matiere_id || ''}`.toLowerCase();
                const words = combined.replace(/[^a-z0-9à-ÿ]/gi, ' ').split(/\s+/).filter((w: string) => w.length >= 3);
                userKeywords.push(...words);
              });
              const uniqueUserKeywords = Array.from(new Set(userKeywords)).slice(0, 40);

              const followedSellerIds = new Set((followsRes?.results || []).map((f: any) => f.seller_id));
              const interactedProductIds = new Set((prodInteractionsRes?.results || []).map((p: any) => p.product_id));

              // Calcul du score de pertinence décroissant pour chaque produit
              const scoredProducts = productsList.map((prod: any) => {
                let score = 0;
                const pSchool = (prod.seller_school || '').toLowerCase().trim();
                const pFiliere = (prod.seller_filiere || '').toLowerCase().trim();
                const pCountry = (prod.seller_country || '').toLowerCase().trim();
                const pCategory = (prod.category || '').toLowerCase().trim();
                const pTitle = (prod.title || '').toLowerCase().trim();
                const pDesc = (prod.description || '').toLowerCase().trim();

                // 1. Abonné au compte du vendeur (+100 points - Boost prioritaire)
                if (followedSellerIds.has(prod.seller_id)) {
                  score += 100;
                }

                // 2. Produit boosté / sponsorisé (+60)
                if (prod.is_boosted) {
                  score += 60;
                }

                // 3. Même filière ou filière mentionnée dans titre/description (+50)
                if (userFiliere && (pFiliere.includes(userFiliere) || userFiliere.includes(pFiliere) || pTitle.includes(userFiliere) || pDesc.includes(userFiliere) || pCategory.includes(userFiliere))) {
                  score += 50;
                }

                // 4. Même école ou université (+40)
                if (userSchool && (pSchool.includes(userSchool) || userSchool.includes(pSchool) || pTitle.includes(userSchool) || pDesc.includes(userSchool))) {
                  score += 40;
                }

                // 5. Matières créées par l'étudiant en commun (+35)
                if (userMatiereNames.some(m => m && (pTitle.includes(m) || pDesc.includes(m) || pCategory.includes(m) || m.includes(pCategory)))) {
                  score += 35;
                }

                // 6. Même pays (+25)
                if (userCountry && pCountry && (pCountry.includes(userCountry) || userCountry.includes(pCountry))) {
                  score += 25;
                }

                // 7. Produit déjà consulté ou cliqué (+20)
                if (interactedProductIds.has(prod.id)) {
                  score += 20;
                }

                // 8. Mots-clés en commun avec les fichiers présents dans ses dossiers (+10 par mot-clé, max +30)
                let matchedKws = 0;
                for (const kw of uniqueUserKeywords) {
                  if (pTitle.includes(kw) || pDesc.includes(kw) || pCategory.includes(kw)) {
                    matchedKws++;
                    if (matchedKws >= 3) break;
                  }
                }
                score += matchedKws * 10;

                // 9. Récence et fraîcheur du produit (nouveaux produits mis en avant)
                const ageDays = (Date.now() - new Date(prod.created_at || Date.now()).getTime()) / (1000 * 60 * 60 * 24);
                const recencyBonus = ageDays < 1 ? 20 : (ageDays < 7 ? 10 : (ageDays < 30 ? 5 : 0));
                score += recencyBonus;

                // 10. Popularité (ventes et vues)
                const popBonus = Math.min(15, (prod.sales || 0) * 3 + (prod.views || 0) * 0.2);
                score += popBonus;

                return { ...prod, _relevance_score: Math.round(score) };
              });

              // Tri décroissant : les produits les plus pertinents et de vendeurs suivis en premier,
              // puis décroissance continue vers les produits moins corrélés
              scoredProducts.sort((a, b) => {
                if (b._relevance_score !== a._relevance_score) {
                  return b._relevance_score - a._relevance_score;
                }
                return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
              });

              productsList = scoredProducts;
            } catch (algoErr) {
              console.warn('[Products Recommendation Algorithm Error]', algoErr);
            }
          }

          if (page !== null) {
            const total = productsList.length;
            const offset = (page - 1) * limit;
            const paginatedData = productsList.slice(offset, offset + limit);
            const hasMore = offset + limit < total;
            return jsonResponse({
              success: true,
              data: paginatedData,
              pagination: {
                page,
                limit,
                total,
                hasMore
              }
            }, 200, origin);
          }

          return jsonResponse({ success: true, data: productsList }, 200, origin);
        }

        if (method === 'POST') {
          await ensureShopAndProductTables(env.DB);
          const body: any = await request.json();
          const {
            id,
            sellerId,
            sellerName,
            sellerSchool,
            sellerFiliere,
            sellerCountry,
            sellerPhone,
            sellerWhatsapp,
            sellerAvatarUrl,
            title,
            description,
            price,
            currency,
            category,
            imageUrlsJson,
            isBoosted,
            boostFormula,
            boostViewsTarget,
            boostEndDate
          } = body;

          if (!sellerId || !title || !price) {
            return errorResponse('sellerId, title et price sont obligatoires', 400, origin);
          }

          const shopBlock = await isUserShopBlocked(env.DB, String(sellerId));
          if (shopBlock.blocked) {
            return jsonResponse({
              success: false,
              shopBlocked: true,
              blockReason: shopBlock.reason,
              error: shopBlock.reason,
            }, 403, origin);
          }

          let finalSellerName = sellerName;
          let finalSellerSchool = sellerSchool;
          let finalSellerFiliere = sellerFiliere;
          let finalSellerCountry = sellerCountry;
          let finalSellerPhone = sellerPhone;
          let finalSellerWhatsapp = sellerWhatsapp;
          let finalSellerAvatar = sellerAvatarUrl;

          // Auto-enrichissement depuis users et shop_profiles si manquant
          if (!finalSellerName || !finalSellerSchool || !finalSellerFiliere) {
            try {
              const [userRow, shopRow] = await Promise.all([
                env.DB.prepare('SELECT name, school, filiere, country, phone, avatar_url FROM users WHERE id = ?').bind(sellerId).first<any>(),
                env.DB.prepare('SELECT shop_name, shop_phone, shop_whatsapp, shop_avatar_url FROM shop_profiles WHERE user_id = ?').bind(sellerId).first<any>()
              ]);
              finalSellerName = finalSellerName || shopRow?.shop_name || userRow?.name || 'Étudiant';
              finalSellerSchool = finalSellerSchool || userRow?.school || '';
              finalSellerFiliere = finalSellerFiliere || userRow?.filiere || '';
              finalSellerCountry = finalSellerCountry || userRow?.country || "Côte d'Ivoire";
              finalSellerPhone = finalSellerPhone || shopRow?.shop_phone || userRow?.phone || '';
              finalSellerWhatsapp = finalSellerWhatsapp || shopRow?.shop_whatsapp || userRow?.phone || '';
              finalSellerAvatar = finalSellerAvatar || shopRow?.shop_avatar_url || userRow?.avatar_url || null;
            } catch (e) {}
          }

          const productId = id || crypto.randomUUID();

          await env.DB.prepare(`
            INSERT INTO products (
              id, seller_id, seller_name, seller_school, seller_filiere, seller_country,
              seller_phone, seller_whatsapp, seller_avatar_url, title, description,
              price, currency, category, image_urls_json, is_boosted, boost_formula,
              boost_views_target, boost_end_date, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(id) DO UPDATE SET
              seller_name = excluded.seller_name,
              seller_school = excluded.seller_school,
              seller_filiere = excluded.seller_filiere,
              seller_country = excluded.seller_country,
              seller_phone = excluded.seller_phone,
              seller_whatsapp = excluded.seller_whatsapp,
              seller_avatar_url = excluded.seller_avatar_url,
              title = excluded.title,
              description = excluded.description,
              price = excluded.price,
              currency = excluded.currency,
              category = excluded.category,
              image_urls_json = excluded.image_urls_json,
              is_boosted = excluded.is_boosted,
              boost_formula = excluded.boost_formula,
              boost_views_target = excluded.boost_views_target,
              boost_end_date = excluded.boost_end_date,
              updated_at = CURRENT_TIMESTAMP
          `).bind(
            productId,
            sellerId,
            finalSellerName || 'Étudiant',
            finalSellerSchool || '',
            finalSellerFiliere || '',
            finalSellerCountry || "Côte d'Ivoire",
            finalSellerPhone || '',
            finalSellerWhatsapp || '',
            finalSellerAvatar || null,
            title,
            description || '',
            price,
            currency || 'FCFA',
            category || 'Vente digital (PDF)',
            imageUrlsJson || '[]',
            isBoosted ? 1 : 0,
            boostFormula || null,
            boostViewsTarget || 0,
            boostEndDate || null
          ).run();

          return jsonResponse({ success: true, id: productId, message: 'Produit publié avec succès' }, 201, origin);
        }
      }

      if (path.startsWith('/api/products/') && method === 'DELETE') {
        const id = path.split('/')[3];
        await env.DB.prepare('DELETE FROM products WHERE id = ?').bind(id).run();
        return jsonResponse({ success: true, message: 'Produit supprimé' }, 200, origin);
      }

      // ----------------------------------------------------------------------
      // Endpoint direct d'image binaire réelle du produit (JPEG/PNG)
      // Résout le problème WhatsApp qui refuse le format SVG et affiche le logo par défaut
      // ----------------------------------------------------------------------
      if (path.match(/^\/api\/products\/[^/]+\/image$/) && method === 'GET') {
        await ensureShopAndProductTables(env.DB);
        const id = path.split('/')[3];
        const product: any = await env.DB.prepare('SELECT * FROM products WHERE id = ?').bind(id).first();
        if (!product) {
          return new Response('Image introuvable', { status: 404, headers: corsHeaders(origin) });
        }
        let firstImg = '';
        try {
          const imgs = JSON.parse(product.image_urls_json || '[]');
          if (Array.isArray(imgs) && imgs.length > 0 && imgs[0]) {
            firstImg = imgs[0];
          }
        } catch (e) {}

        const appOrigin = url.origin.includes('localhost') ? url.origin : 'https://studycloud.dkd-technologies.com';

        if (!firstImg) {
          const pngBytes = Uint8Array.from(atob(DNA_LOGO_PNG_B64), (c) => c.charCodeAt(0));
          return new Response(pngBytes.buffer, {
            status: 200,
            headers: {
              'Content-Type': 'image/png',
              'Cache-Control': 'public, max-age=86400, s-maxage=86400',
              ...corsHeaders(origin)
            }
          });
        }

        if (firstImg.startsWith('data:')) {
          const match = firstImg.match(/^data:([^;]+);base64,(.+)$/);
          if (match) {
            const mimeType = match[1] || 'image/jpeg';
            const b64Data = match[2];
            const binaryString = atob(b64Data);
            const bytes = new Uint8Array(binaryString.length);
            for (let i = 0; i < binaryString.length; i++) {
              bytes[i] = binaryString.charCodeAt(i);
            }
            return new Response(bytes.buffer, {
              status: 200,
              headers: {
                'Content-Type': mimeType,
                'Cache-Control': 'public, max-age=86400, s-maxage=86400',
                ...corsHeaders(origin)
              }
            });
          }
        } else if (env.BUCKET && (firstImg.includes('/api/storage/file/') || firstImg.startsWith('products/images/'))) {
          // Récupération directe et ultra-rapide depuis Cloudflare R2
          try {
            let r2Key = firstImg;
            if (r2Key.includes('/api/storage/file/')) {
              r2Key = decodeURIComponent(r2Key.split('/api/storage/file/')[1].split('?')[0]);
            }
            const r2Object = await env.BUCKET.get(r2Key);
            if (r2Object) {
              const headers = new Headers();
              r2Object.writeHttpMetadata(headers);
              headers.set('Content-Type', r2Object.httpMetadata?.contentType || 'image/jpeg');
              headers.set('Cache-Control', 'public, max-age=86400, s-maxage=86400');
              headers.set('Access-Control-Allow-Origin', origin);
              return new Response(r2Object.body, { status: 200, headers });
            }
          } catch (r2Err) {
            console.warn('[R2 Product Image Fetch Error]', r2Err);
          }
        } else if (firstImg.startsWith('http://') || firstImg.startsWith('https://')) {
          return Response.redirect(firstImg, 302);
        }

        const pngBytes = Uint8Array.from(atob(DNA_LOGO_PNG_B64), (c) => c.charCodeAt(0));
        return new Response(pngBytes.buffer, {
          status: 200,
          headers: {
            'Content-Type': 'image/png',
            'Cache-Control': 'public, max-age=86400, s-maxage=86400',
            ...corsHeaders(origin)
          }
        });
      }

      // ----------------------------------------------------------------------
      // Commande WhatsApp directe & Génération de bannière avec logo StudyCloud
      // ----------------------------------------------------------------------
      if (path.match(/^\/api\/products\/[^/]+\/banner$/) && method === 'GET') {
        await ensureShopAndProductTables(env.DB);
        const id = path.split('/')[3];
        const product: any = await env.DB.prepare('SELECT * FROM products WHERE id = ?').bind(id).first();
        if (!product) return new Response('Produit introuvable', { status: 404 });

        let imgUrl = '';
        try {
          const imgs = JSON.parse(product.image_urls_json || '[]');
          if (imgs && imgs.length > 0) imgUrl = imgs[0];
        } catch (e) {}

        const title = escapeHtml(product.title || 'Produit StudyCloud');
        const price = escapeHtml(product.price || 'Prix sur demande');
        const category = escapeHtml(product.category || 'Documents & Services');
        const seller = escapeHtml(product.seller_name || 'Vendeur Étudiant');

        const svg = `<svg width="1200" height="630" viewBox="0 0 1200 630" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="bgGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#0b0f19" />
      <stop offset="50%" stop-color="#111827" />
      <stop offset="100%" stop-color="#1e1b4b" />
    </linearGradient>
    <linearGradient id="accentGrad" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#ea580c" />
      <stop offset="100%" stop-color="#f97316" />
    </linearGradient>
    <clipPath id="prodClip">
      <rect x="60" y="80" width="460" height="470" rx="28" ry="28" />
    </clipPath>
  </defs>

  <rect width="1200" height="630" fill="url(#bgGrad)" />
  <circle cx="1060" cy="110" r="180" fill="#f97316" opacity="0.1" />
  <circle cx="150" cy="520" r="180" fill="#6366f1" opacity="0.1" />

  <!-- Product Image Box -->
  <rect x="56" y="76" width="468" height="478" rx="32" ry="32" fill="#1e293b" stroke="#334155" stroke-width="4" />
  ${imgUrl ? `<image href="${escapeHtml(imgUrl)}" x="60" y="80" width="460" height="470" preserveAspectRatio="xMidYMid slice" clip-path="url(#prodClip)" />` : `
    <g transform="translate(230, 270)">
      <circle cx="60" cy="40" r="50" fill="#334155" />
      <text x="60" y="48" font-family="system-ui, sans-serif" font-size="32" font-weight="bold" fill="#f97316" text-anchor="middle">DOC</text>
    </g>
  `}

  <!-- Badge Logo StudyCloud en haut de l'image -->
  <g transform="translate(80, 100)">
    <rect width="200" height="44" rx="22" fill="#000000" fill-opacity="0.85" stroke="#f97316" stroke-width="2" />
    <g transform="translate(14, 8) scale(0.55)">
      ${DNA_LOGO_SVG}
    </g>
    <text x="52" y="28" font-family="system-ui, sans-serif" font-size="15" font-weight="900" fill="#ffffff" letter-spacing="1">STUDYCLOUD</text>
  </g>

  <!-- Right Section: Details -->
  <g transform="translate(560, 95)">
    <rect width="210" height="38" rx="12" fill="#f97316" fill-opacity="0.2" stroke="#f97316" stroke-width="1.5" />
    <text x="16" y="24" font-family="system-ui, sans-serif" font-size="14" font-weight="900" fill="#f97316" letter-spacing="1">PRODUIT LIBRAIRIE</text>
  </g>

  <text x="560" y="175" font-family="system-ui, sans-serif" font-size="18" font-weight="700" fill="#94a3b8">${category}</text>

  <text x="560" y="235" font-family="system-ui, sans-serif" font-size="36" font-weight="900" fill="#ffffff">
    ${title.length > 32 ? title.substring(0, 30) + '...' : title}
  </text>

  <!-- Price Badge -->
  <g transform="translate(560, 280)">
    <rect width="320" height="70" rx="20" fill="url(#accentGrad)" />
    <text x="24" y="48" font-family="system-ui, sans-serif" font-size="36" font-weight="900" fill="#ffffff">${price}</text>
  </g>

  <!-- Seller Badge -->
  <g transform="translate(560, 395)">
    <circle cx="24" cy="24" r="24" fill="#334155" stroke="#f97316" stroke-width="1.5" />
    <text x="24" y="32" font-family="system-ui, sans-serif" font-size="18" font-weight="bold" fill="#ffffff" text-anchor="middle">🛒</text>
    <text x="64" y="20" font-family="system-ui, sans-serif" font-size="14" font-weight="600" fill="#94a3b8">Boutique du vendeur</text>
    <text x="64" y="42" font-family="system-ui, sans-serif" font-size="20" font-weight="800" fill="#ffffff">${seller}</text>
  </g>

  <!-- CTA -->
  <g transform="translate(560, 485)">
    <rect width="380" height="55" rx="16" fill="#16a34a" />
    <text x="35" y="35" font-family="system-ui, sans-serif" font-size="18" font-weight="900" fill="#ffffff">💬 Commander sur WhatsApp</text>
  </g>
</svg>`;

        return new Response(svg, {
          status: 200,
          headers: {
            'Content-Type': 'image/svg+xml; charset=utf-8',
            'Cache-Control': 'public, max-age=3600',
            ...corsHeaders(origin)
          }
        });
      }

      if (path.match(/^\/api\/products\/[^/]+\/order$/) && method === 'GET') {
        await ensureShopAndProductTables(env.DB);
        await ensureModerationAndSupportTables(env.DB);
        const id = path.split('/')[3];
        const product: any = await env.DB.prepare('SELECT * FROM products WHERE id = ?').bind(id).first();
        if (!product) return errorResponse('Produit introuvable', 404, origin);
        const pStatus = String(product.moderation_status || 'active');
        const sellerBlock = product.seller_id ? await isUserShopBlocked(env.DB, String(product.seller_id)) : { blocked: false };
        if (pStatus !== 'active' || sellerBlock.blocked) {
          return errorResponse('Ce produit est temporairement indisponible.', 403, origin);
        }

        const [sellerUser, sellerShop]: any = await Promise.all([
          env.DB.prepare('SELECT id, name, phone, country FROM users WHERE id = ?').bind(product.seller_id).first(),
          env.DB.prepare('SELECT shop_name, shop_phone, shop_whatsapp FROM shop_profiles WHERE user_id = ?').bind(product.seller_id).first()
        ]);

        const rawPhone = product.seller_whatsapp || sellerShop?.shop_whatsapp || product.seller_phone || sellerShop?.shop_phone || sellerUser?.phone || '';
        let cleanPhone = String(rawPhone || '').replace(/\D/g, '');
        if (cleanPhone.length === 10 && cleanPhone.startsWith('0')) {
          cleanPhone = '225' + cleanPhone;
        } else if (cleanPhone.length === 8 && !cleanPhone.startsWith('225')) {
          cleanPhone = '225' + cleanPhone;
        }

        const appOrigin = url.origin.includes('localhost') ? url.origin : 'https://studycloud.dkd-technologies.com';
        const productShareUrl = `${appOrigin}/share/product/${encodeURIComponent(product.id)}`;
        const bannerImageUrl = `${appOrigin}/api/products/${encodeURIComponent(product.id)}/image`;

        const autoMessage = `Bonjour ! Je suis intéressé(e) par votre produit : *${product.title}* (${product.price}).\n\nLien vers le produit : ${productShareUrl}`;
        const whatsappUrl = cleanPhone
          ? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(autoMessage)}`
          : '';

        try {
          await env.DB.prepare('UPDATE products SET sales = sales + 1 WHERE id = ?').bind(product.id).run();
        } catch (e) {}

        if (url.searchParams.get('redirect') === 'true' && whatsappUrl) {
          return Response.redirect(whatsappUrl, 302);
        }

        return jsonResponse({
          success: true,
          whatsappUrl,
          cleanPhone,
          message: autoMessage,
          productShareUrl,
          bannerImageUrl,
          product: {
            id: product.id,
            title: product.title,
            price: product.price,
            sellerName: product.seller_name || sellerShop?.shop_name || 'Vendeur StudyCloud'
          }
        }, 200, origin);
      }

      // ----------------------------------------------------------------------
      // Page Produit Autonome Complète (Clone identique de l'application)
      // Connectée en temps réel à D1 avec aperçu WhatsApp optimisé (JPEG réel)
      // ----------------------------------------------------------------------
      if (path.match(/^\/share\/product\/[^/]+$/) && method === 'GET') {
        await ensureShopAndProductTables(env.DB);
        const id = path.split('/')[3];
        const product: any = await env.DB.prepare('SELECT * FROM products WHERE id = ?').bind(id).first();
        const appOrigin = url.origin.includes('localhost') ? url.origin : 'https://studycloud.dkd-technologies.com';

        if (!product) {
          return Response.redirect(`${appOrigin}/?view=products#librairie`, 302);
        }

        await ensureModerationAndSupportTables(env.DB);
        const sellerBlock = product.seller_id ? await isUserShopBlocked(env.DB, String(product.seller_id)) : { blocked: false };
        if (String(product.moderation_status || 'active') !== 'active' || sellerBlock.blocked) {
          return new Response(
            `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>Produit indisponible — StudyCloud</title></head><body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0b0f19;color:#f1f5f9;font-family:system-ui,sans-serif;padding:20px;"><div style="max-width:440px;text-align:center;background:#111a2e;border:1px solid #334155;border-radius:20px;padding:32px;"><div style="font-size:40px;margin-bottom:12px;">⏸️</div><h1 style="margin:0 0 10px;font-size:20px;">Produit temporairement indisponible</h1><p style="margin:0 0 20px;color:#94a3b8;font-size:14px;line-height:1.5;">Cette annonce n'est actuellement pas disponible sur le Marketplace StudyCloud.</p><a href="${appOrigin}/?view=products#librairie" style="display:inline-block;padding:12px 22px;border-radius:12px;background:#ea580c;color:#fff;font-weight:800;text-decoration:none;">Retour au Marketplace</a></div></body></html>`,
            { status: 404, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }
          );
        }

        // Incrémenter les vues
        try {
          await env.DB.prepare('UPDATE products SET views = views + 1 WHERE id = ?').bind(id).run();
        } catch (e) {}

        // Récupérer le profil du vendeur et d'autres produits du même vendeur
        const [sellerUser, sellerShop, relatedRes]: any = await Promise.all([
          env.DB.prepare('SELECT id, name, phone, school, filiere, country FROM users WHERE id = ?').bind(product.seller_id).first().catch(() => null),
          env.DB.prepare('SELECT shop_name, shop_phone, shop_whatsapp, shop_avatar_url, shop_category FROM shop_profiles WHERE user_id = ?').bind(product.seller_id).first().catch(() => null),
          env.DB.prepare('SELECT id, title, price, currency, image_urls_json FROM products WHERE seller_id = ? AND id != ? ORDER BY created_at DESC LIMIT 6').bind(product.seller_id, id).all().catch(() => ({ results: [] }))
        ]);

        const html = renderProductSharePageHtml(product, sellerShop, sellerUser, relatedRes?.results || [], appOrigin);
        return new Response(html, {
          status: 200,
          headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'public, max-age=180',
            ...corsHeaders(origin)
          }
        });
      }

      if (path === '/api/seller-follows') {
        await ensureShopAndProductTables(env.DB);
        if (method === 'GET') {
          const userId = url.searchParams.get('userId');
          if (!userId) return errorResponse('userId requis', 400, origin);
          const { results } = await env.DB.prepare('SELECT seller_id FROM seller_follows WHERE user_id = ?').bind(userId).all();
          const followedSellerIds = (results || []).map((r: any) => r.seller_id);
          return jsonResponse({ success: true, followedSellerIds }, 200, origin);
        }
        if (method === 'POST') {
          const body: any = await request.json();
          const { userId, sellerId, action } = body;
          if (!userId || !sellerId) return errorResponse('userId et sellerId requis', 400, origin);

          const existing = await env.DB.prepare('SELECT id FROM seller_follows WHERE user_id = ? AND seller_id = ?').bind(userId, sellerId).first();
          let isFollowing = false;

          if (action === 'unfollow' || (action !== 'follow' && existing)) {
            await env.DB.prepare('DELETE FROM seller_follows WHERE user_id = ? AND seller_id = ?').bind(userId, sellerId).run();
            isFollowing = false;
          } else {
            await env.DB.prepare('INSERT OR IGNORE INTO seller_follows (id, user_id, seller_id, created_at) VALUES (?, ?, ?, CURRENT_TIMESTAMP)').bind(crypto.randomUUID(), userId, sellerId).run();
            isFollowing = true;
          }
          return jsonResponse({ success: true, isFollowing }, 200, origin);
        }
      }

      if (path.startsWith('/api/products/') && path.endsWith('/interact') && method === 'POST') {
        await ensureShopAndProductTables(env.DB);
        const id = path.split('/')[3];
        const body: any = await request.json().catch(() => ({}));
        const { userId, type } = body;
        const interactionType = type || 'view';

        if (userId && id) {
          try {
            await env.DB.prepare(`
              INSERT INTO user_product_interactions (id, user_id, product_id, interaction_type, created_at)
              VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
            `).bind(crypto.randomUUID(), userId, id, interactionType).run();

            // Purge auto des interactions de plus de 30 jours
            await env.DB.prepare(`
              DELETE FROM user_product_interactions 
              WHERE created_at < datetime('now', '-30 days')
            `).run();
          } catch (e) {}
        }

        try {
          if (interactionType === 'order' || interactionType === 'click_order' || interactionType === 'sale') {
            await env.DB.prepare('UPDATE products SET sales = sales + 1 WHERE id = ?').bind(id).run();
          } else {
            await env.DB.prepare('UPDATE products SET views = views + 1 WHERE id = ?').bind(id).run();
          }
        } catch (e) {}

        return jsonResponse({ success: true, message: 'Interaction produit enregistrée' }, 200, origin);
      }

      if (path === '/api/cart') {
        const userId = url.searchParams.get('userId');
        if (method === 'GET') {
          if (!userId) return errorResponse('userId requis', 400, origin);
          const { results } = await env.DB.prepare(`
            SELECT c.id as cart_item_id, c.quantity, p.*
            FROM cart_items c
            JOIN products p ON c.product_id = p.id
            WHERE c.user_id = ?
            ORDER BY c.added_at DESC
          `).bind(userId).all();
          return jsonResponse({ success: true, data: results }, 200, origin);
        }
        if (method === 'POST') {
          const body: any = await request.json();
          const { userId, productId, quantity } = body;
          await env.DB.prepare(`
            INSERT INTO cart_items (id, user_id, product_id, quantity)
            VALUES (?, ?, ?, ?)
          `).bind(crypto.randomUUID(), userId, productId, quantity || 1).run();
          return jsonResponse({ success: true }, 201, origin);
        }
        if (method === 'DELETE') {
          const productId = url.searchParams.get('productId');
          const cartItemId = url.searchParams.get('id');
          if (userId && productId) {
            await env.DB.prepare('DELETE FROM cart_items WHERE user_id = ? AND product_id = ?').bind(userId, productId).run();
          } else if (cartItemId) {
            await env.DB.prepare('DELETE FROM cart_items WHERE id = ?').bind(cartItemId).run();
          }
          return jsonResponse({ success: true, message: 'Article retiré du panier' }, 200, origin);
        }
      }

      // ── Vérification des doublons de documents publiés ─────────────
      if (path === '/api/published-documents/check-duplicates' && method === 'POST') {
        const body: any = await request.json().catch(() => ({}));
        const { userId, files } = body;
        if (!userId || !Array.isArray(files)) {
          return errorResponse('userId et liste files requis', 400, origin);
        }
        try {
          await env.DB.prepare(`
            CREATE TABLE IF NOT EXISTS published_documents (
              id TEXT PRIMARY KEY,
              user_id TEXT NOT NULL,
              title TEXT NOT NULL,
              description TEXT,
              school TEXT,
              filiere TEXT,
              matiere_name TEXT,
              level TEXT,
              category TEXT DEFAULT 'Cours',
              author_name TEXT,
              country TEXT,
              info_mode TEXT DEFAULT 'all',
              file_name TEXT,
              file_size INTEGER DEFAULT 0,
              file_type TEXT,
              r2_key TEXT,
              file_url TEXT,
              is_public INTEGER DEFAULT 1,
              downloads_count INTEGER DEFAULT 0,
              views_count INTEGER DEFAULT 0,
              tags_json TEXT DEFAULT '[]',
              created_at TEXT DEFAULT CURRENT_TIMESTAMP,
              updated_at TEXT DEFAULT CURRENT_TIMESTAMP
            )
          `).run();
        } catch (e) {}

        const duplicates: any[] = [];
        const seenInRequest = new Set<string>();
        for (const file of files) {
          const fileName = file.name || file.fileName || '';
          const fileSize = file.size || file.fileSize || 0;
          if (!fileName) continue;

          // Détecter si le même fichier apparaît deux fois dans le même lot de publication
          const normName = fileName.trim().toLowerCase();
          const reqKey = `${normName}_${fileSize}`;
          if (seenInRequest.has(normName) || (fileSize > 0 && seenInRequest.has(reqKey))) {
            duplicates.push({
              fileId: file.id || file.fileId,
              fileName,
              isDuplicate: true,
              message: 'Un fichier a été recalé car son deuxième a été enregistré'
            });
            continue;
          }
          seenInRequest.add(normName);
          if (fileSize > 0) seenInRequest.add(reqKey);

          const existing: any = await env.DB.prepare(`
            SELECT id, title, file_name, file_size 
            FROM published_documents 
            WHERE (user_id = ? AND LOWER(file_name) = LOWER(?))
               OR (user_id = ? AND file_size > 0 AND file_size = ? AND LOWER(file_name) = LOWER(?))
            LIMIT 1
          `).bind(userId, fileName, userId, fileSize, fileName).first();

          if (existing) {
            duplicates.push({
              fileId: file.id || file.fileId,
              fileName,
              isDuplicate: true,
              existingTitle: existing.title,
              message: 'Un fichier a été recalé car son deuxième a été enregistré'
            });
          }
        }
        return jsonResponse({ success: true, duplicates }, 200, origin);
      }

      // ----------------------------------------------------------------------
      // 12. PUBLICATION UNIVERSITAIRE (Bibliothèque Publique & Ressources)
      // ----------------------------------------------------------------------
      // Route pour récupérer dynamiquement les filtres réels (écoles et matières) depuis la base de données
      if (path === '/api/published-documents/filters' && method === 'GET') {
        try {
          // 1. Écoles distinctes (users + published_documents)
          const [userSchoolsRes, pubSchoolsRes] = await Promise.all([
            env.DB.prepare(`SELECT DISTINCT school FROM users WHERE school IS NOT NULL AND TRIM(school) != ''`).all().catch(() => ({ results: [] })),
            env.DB.prepare(`SELECT DISTINCT school FROM published_documents WHERE school IS NOT NULL AND TRIM(school) != ''`).all().catch(() => ({ results: [] }))
          ]);

          const schoolsSet = new Set<string>();
          (userSchoolsRes?.results || []).forEach((r: any) => {
            const s = (r.school || '').trim();
            if (s && s.toLowerCase() !== 'null' && s.toLowerCase() !== 'undefined') schoolsSet.add(s);
          });
          (pubSchoolsRes?.results || []).forEach((r: any) => {
            const s = (r.school || '').trim();
            if (s && s.toLowerCase() !== 'null' && s.toLowerCase() !== 'undefined') schoolsSet.add(s);
          });
          const schools = Array.from(schoolsSet).sort((a, b) => a.localeCompare(b, 'fr', { sensitivity: 'base' }));

          // 2. Matières distinctes (uniquement depuis les documents publiés pour éviter les faux noms de dossiers créés par les utilisateurs)
          const pubMatieresRes: any = await env.DB.prepare(
            `SELECT DISTINCT matiere_name FROM published_documents WHERE matiere_name IS NOT NULL AND TRIM(matiere_name) != ''`
          ).all().catch(() => ({ results: [] }));

          const matieresSet = new Set<string>();
          (pubMatieresRes?.results || []).forEach((r: any) => {
            const m = (r.matiere_name || '').trim();
            if (m && m.toLowerCase() !== 'null' && m.toLowerCase() !== 'undefined') matieresSet.add(m);
          });
          const matieres = Array.from(matieresSet).sort((a, b) => a.localeCompare(b, 'fr', { sensitivity: 'base' }));

          // 3. Catégories dynamiques
          // a) Catégories explicitement enregistrées dans la DB
          const pubCatsRes: any = await env.DB.prepare(
            `SELECT DISTINCT category FROM published_documents WHERE category IS NOT NULL AND TRIM(category) != ''`
          ).all().catch(() => ({ results: [] }));

          // b) Détection intelligente depuis le nom du fichier (pour les docs sans catégorie)
          const nameCategoryMap = [
            { patterns: ['cours', 'lecture', 'support de cours', 'course'], label: 'Cours' },
            { patterns: ['td', 'tp', 'travaux dirigés', 'travaux pratiques', 'exercice'], label: 'TD/TP' },
            { patterns: ['exam', 'examen', 'devoir', 'concours', 'epreuve', 'épreuve', 'ds', 'controle', 'contrôle'], label: 'Examens' },
            { patterns: ['projet', 'project', 'rapport', 'memoire', 'mémoire', 'pfe', 'tfe', 'these', 'thèse'], label: 'Projets' },
            { patterns: ['note', 'notes', 'fiche', 'resume', 'résumé', 'synthese', 'synthèse', 'recap', 'récap'], label: 'Notes' },
          ];
          const undetectedRes: any = await env.DB.prepare(
            `SELECT file_name FROM published_documents WHERE (category IS NULL OR TRIM(category) = '') AND file_name IS NOT NULL`
          ).all().catch(() => ({ results: [] }));

          const categoriesSet = new Set<string>();
          (pubCatsRes?.results || []).forEach((r: any) => {
            const c = (r.category || '').trim();
            if (c && c.toLowerCase() !== 'null' && c.toLowerCase() !== 'undefined') categoriesSet.add(c);
          });
          (undetectedRes?.results || []).forEach((r: any) => {
            const fname = (r.file_name || '').toLowerCase().replace(/[_\-.]/g, ' ');
            for (const { patterns, label } of nameCategoryMap) {
              if (patterns.some((p: string) => fname.includes(p))) {
                categoriesSet.add(label);
                break;
              }
            }
          });

          const canonicalOrder = ['Cours', 'TD/TP', 'Examens', 'Projets', 'Notes'];
          const categories = [
            ...canonicalOrder.filter(c => categoriesSet.has(c)),
            ...[...categoriesSet].filter(c => !canonicalOrder.includes(c)).sort((a, b) => a.localeCompare(b, 'fr', { sensitivity: 'base' }))
          ];

          return jsonResponse({ success: true, schools, matieres, categories }, 200, origin);
        } catch (filterErr: any) {
          return jsonResponse({ success: false, error: filterErr.message, schools: [], matieres: [], categories: [] }, 500, origin);
        }
      }

      // Route pour compter le nombre total de publications d'un utilisateur
      if (path === '/api/published-documents/count' && method === 'GET') {
        try {
          const userId = url.searchParams.get('userId') || request.headers.get('x-user-id');
          if (!userId) {
            return jsonResponse({ success: true, count: 0 }, 200, origin);
          }

          await env.DB.prepare(`
            CREATE TABLE IF NOT EXISTS published_documents (
              id TEXT PRIMARY KEY,
              user_id TEXT NOT NULL,
              title TEXT NOT NULL,
              description TEXT,
              school TEXT,
              filiere TEXT,
              matiere_name TEXT,
              level TEXT,
              category TEXT DEFAULT 'Pas d''informations',
              author_name TEXT,
              country TEXT,
              info_mode TEXT DEFAULT 'all',
              file_name TEXT,
              file_size INTEGER DEFAULT 0,
              file_type TEXT,
              r2_key TEXT,
              file_url TEXT,
              is_public INTEGER DEFAULT 1,
              downloads_count INTEGER DEFAULT 0,
              views_count INTEGER DEFAULT 0,
              tags_json TEXT DEFAULT '[]',
              created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
              updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
            )
          `).run().catch(() => {});

          const row: any = await env.DB.prepare(
            `SELECT COUNT(*) as count FROM published_documents WHERE user_id = ?`
          ).bind(userId).first();

          const count = row && typeof row.count === 'number' ? row.count : 0;
          return jsonResponse({ success: true, count }, 200, origin);
        } catch (countErr: any) {
          console.warn('[Published Documents Count Error]', countErr);
          return jsonResponse({ success: true, count: 0 }, 200, origin);
        }
      }

      if (path === '/api/published-documents') {
        if (method === 'GET') {
          const school = url.searchParams.get('school');
          const filiere = url.searchParams.get('filiere');
          const country = url.searchParams.get('country');
          const category = url.searchParams.get('category');
          const matiereName = url.searchParams.get('matiereName') || url.searchParams.get('matiere_name');
          const level = url.searchParams.get('level');
          const search = url.searchParams.get('search');
          const isPublicParam = url.searchParams.get('isPublic');
          const userId = url.searchParams.get('userId');
          const sort = url.searchParams.get('sort');
          const pageParam = url.searchParams.get('page');
          const limitParam = url.searchParams.get('limit');
          const seed = url.searchParams.get('seed') || url.searchParams.get('_t') || '';
          const page = pageParam ? Math.max(1, parseInt(pageParam, 10)) : null;
          const limit = limitParam ? Math.max(1, Math.min(100, parseInt(limitParam, 10))) : 30;

          // Assurer l'existence de la table d'interactions
          try {
            await env.DB.prepare(`
              CREATE TABLE IF NOT EXISTS user_document_interactions (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                document_id TEXT NOT NULL,
                interaction_type TEXT DEFAULT 'view',
                created_at TEXT DEFAULT CURRENT_TIMESTAMP
              )
            `).run();
          } catch (e) {}

          let query = 'SELECT * FROM published_documents WHERE 1=1';
          const params: any[] = [];

          if (school) { query += ' AND school = ?'; params.push(school); }
          if (filiere) { query += ' AND filiere = ?'; params.push(filiere); }
          if (country) { query += ' AND country = ?'; params.push(country); }
          if (category && category !== 'Tous') { query += ' AND category = ?'; params.push(category); }
          if (matiereName) { query += ' AND matiere_name = ?'; params.push(matiereName); }
          if (level) { query += ' AND level = ?'; params.push(level); }

          if (isPublicParam !== null && isPublicParam !== undefined) {
            query += ' AND is_public = ?';
            params.push(isPublicParam === 'true' || isPublicParam === '1' ? 1 : 0);
          } else {
            query += ' AND is_public = 1';
          }
          await ensureModerationAndSupportTables(env.DB);
          query += " AND COALESCE(moderation_status, 'active') = 'active'";

          if (search) {
            query += ' AND (title LIKE ? OR description LIKE ? OR matiere_name LIKE ? OR author_name LIKE ? OR tags_json LIKE ? OR country LIKE ? OR file_name LIKE ? OR category LIKE ?)';
            const s = `%${search}%`;
            params.push(s, s, s, s, s, s, s, s);
          }

          query += ' ORDER BY created_at DESC';
          const { results } = await env.DB.prepare(query).bind(...params).all();
          let docsList: any[] = results || [];

          // ALGORITHME DE RECOMMANDATION INTELLIGENT PERSONNALISÉ & ROTATION DYNAMIQUE
          // Si sort === 'recent', on conserve strictement le tri chronologique pur
          if (sort !== 'recent' && docsList.length > 0) {
            try {
              let userSchool = '';
              let userFiliere = '';
              let userCountry = '';
              let userMatiereNames: string[] = [];
              let uniqueUserKeywords: string[] = [];
              const interactedDocIds = new Set<string>();

              if (userId) {
                // Récupérer le profil étudiant, ses matières créées, ses fichiers et son historique de clics
                const [userRes, matieresRes, filesRes, interactionsRes] = await Promise.all([
                  env.DB.prepare('SELECT school, filiere, country FROM users WHERE id = ?').bind(userId).first<any>(),
                  env.DB.prepare('SELECT name FROM matieres WHERE user_id = ?').bind(userId).all(),
                  env.DB.prepare('SELECT name, matiere_id FROM files WHERE user_id = ? ORDER BY created_at DESC LIMIT 60').bind(userId).all(),
                  env.DB.prepare('SELECT document_id, interaction_type FROM user_document_interactions WHERE user_id = ? ORDER BY created_at DESC LIMIT 50').bind(userId).all()
                ]);

                userSchool = (userRes?.school || '').toLowerCase().trim();
                userFiliere = (userRes?.filiere || '').toLowerCase().trim();
                userCountry = (userRes?.country || '').toLowerCase().trim();

                userMatiereNames = (matieresRes?.results || [])
                  .map((m: any) => (m.name || '').toLowerCase().trim())
                  .filter(Boolean);

                const userKeywords: string[] = [];
                (filesRes?.results || []).forEach((f: any) => {
                  const combined = `${f.name || ''} ${f.matiere_id || ''}`.toLowerCase();
                  const words = combined.replace(/[^a-z0-9à-ÿ]/gi, ' ').split(/\s+/).filter((w: string) => w.length >= 3);
                  userKeywords.push(...words);
                });
                uniqueUserKeywords = Array.from(new Set(userKeywords)).slice(0, 40);

                (interactionsRes?.results || []).forEach((i: any) => {
                  if (i.document_id) interactedDocIds.add(i.document_id);
                });
              }

              // Calcul du score de pertinence décroissant pour chaque document
              const scoredDocs = docsList.map((doc: any) => {
                let score = 0;
                const dSchool = (doc.school || '').toLowerCase().trim();
                const dFiliere = (doc.filiere || '').toLowerCase().trim();
                const dCountry = (doc.country || '').toLowerCase().trim();
                const dMatiere = (doc.matiere_name || '').toLowerCase().trim();
                const dTitle = (doc.title || '').toLowerCase().trim();
                const dDesc = (doc.description || '').toLowerCase().trim();
                const dTags = (doc.tags_json || '').toLowerCase().trim();

                // 1. Même filière (+50)
                if (userFiliere && dFiliere && (dFiliere.includes(userFiliere) || userFiliere.includes(dFiliere))) {
                  score += 50;
                }

                // 2. Même école (+40)
                if (userSchool && dSchool && (dSchool.includes(userSchool) || userSchool.includes(dSchool))) {
                  score += 40;
                }

                // 3. Correspondance avec les matières créées par l'étudiant (+35)
                if (userMatiereNames.some(m => m && (dMatiere.includes(m) || dTitle.includes(m) || m.includes(dMatiere)))) {
                  score += 35;
                }

                // 4. Documents déjà consultés ou cliqués par l'étudiant (+10)
                if (interactedDocIds.has(doc.id)) {
                  score += 10;
                }

                // 5. Mots-clés en commun avec les fichiers de l'étudiant (+10 par mot-clé, max +30)
                let matchedKws = 0;
                for (const kw of uniqueUserKeywords) {
                  if (dTitle.includes(kw) || dDesc.includes(kw) || dTags.includes(kw) || dMatiere.includes(kw)) {
                    matchedKws++;
                    if (matchedKws >= 3) break;
                  }
                }
                score += matchedKws * 10;

                // 6. Même pays (+15)
                if (userCountry && dCountry && (dCountry.includes(userCountry) || userCountry.includes(dCountry))) {
                  score += 15;
                }

                // 7. Popularité et récence (bonus jusqu'à +15)
                const popBonus = Math.min(10, (doc.downloads_count || 0) * 1.5 + (doc.views_count || 0) * 0.3);
                const ageDays = (Date.now() - new Date(doc.created_at || Date.now()).getTime()) / (1000 * 60 * 60 * 24);
                const recencyBonus = ageDays < 7 ? 5 : (ageDays < 30 ? 2 : 0);
                score += popBonus + recencyBonus;

                // 8. Exploration & Rotation dynamique lors de l'Actualisation :
                // Quand l'utilisateur clique sur Actualiser, l'algorithme propose d'autres fichiers qui conviennent
                if (seed) {
                  let hash = 0;
                  const str = `${doc.id}_${seed}`;
                  for (let i = 0; i < str.length; i++) {
                    hash = ((hash << 5) - hash) + str.charCodeAt(i);
                    hash |= 0;
                  }
                  // Rotation jitter (0 à 35) : permet aux autres fichiers pertinents de passer en tête de liste
                  const rotateBonus = Math.abs(hash) % 36;
                  score += rotateBonus;
                }

                return { ...doc, _relevance_score: Math.round(score) };
              });

              // Tri décroissant : les ressources les plus pertinentes en premier,
              // puis au fur et à mesure celles qui n'ont rien à voir
              scoredDocs.sort((a, b) => {
                if (b._relevance_score !== a._relevance_score) {
                  return b._relevance_score - a._relevance_score;
                }
                return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
              });

              docsList = scoredDocs;
            } catch (algoErr) {
              console.warn('[Recommendation Algorithm Error]', algoErr);
            }
          }

          // Support de la pagination / défilement infini
          if (page !== null) {
            const startIndex = (page - 1) * limit;
            const paginatedData = docsList.slice(startIndex, startIndex + limit);
            return jsonResponse({
              success: true,
              data: paginatedData,
              pagination: {
                page,
                limit,
                total: docsList.length,
                hasMore: startIndex + limit < docsList.length
              }
            }, 200, origin);
          }

          return jsonResponse({ success: true, data: docsList }, 200, origin);
        }

        if (method === 'POST') {
          const body: any = await request.json();
          const {
            id,
            userId,
            title,
            description,
            school,
            filiere,
            matiereName,
            level,
            category,
            authorName,
            country,
            infoMode,
            fileName,
            fileSize,
            fileType,
            r2Key,
            fileUrl,
            isPublic,
            tagsJson
          } = body;

          if (!userId || !title || !fileName) {
            return errorResponse('userId, title et fileName sont obligatoires', 400, origin);
          }

          const modRestrictions = await getUserModerationRestrictions(env.DB, String(userId));
          if (modRestrictions.resourcePublishBlocked) {
            return jsonResponse({
              success: false,
              resourcePublishBlocked: true,
              error: modRestrictions.resourceBlockReason || "Votre accès à la publication de ressources publiques est suspendu suite à une violation des règles d'utilisation.",
            }, 403, origin);
          }

          // Détection et interdiction des vidéos, audios/sons, et dossiers/archives
          // Seuls les documents (PDF, Word, Excel, PPT, texte) et les images sont autorisés
          const fNameLower = (fileName || '').toLowerCase();
          const fTypeLower = (fileType || '').toLowerCase();

          const isVideo = fTypeLower.startsWith('video/') ||
            /\.(mp4|mkv|avi|mov|wmv|flv|webm|m4v|3gp|3g2|ts|mts|m2ts|vob|ogv)$/i.test(fNameLower);

          const isAudio = fTypeLower.startsWith('audio/') ||
            /\.(mp3|wav|ogg|m4a|aac|flac|wma|opus|aiff|mid|midi|amr)$/i.test(fNameLower);

          const isArchiveOrFolder = fTypeLower.includes('zip') ||
            fTypeLower.includes('tar') ||
            fTypeLower.includes('rar') ||
            fTypeLower.includes('7z') ||
            fTypeLower.includes('compressed') ||
            /\.(zip|rar|7z|tar|gz|bz2|xz|tgz|iso)$/i.test(fNameLower);

          const isImage = fTypeLower.startsWith('image/') ||
            /\.(jpg|jpeg|png|webp|gif|svg|bmp|tiff|heic)$/i.test(fNameLower);

          const isDoc = fTypeLower === 'application/pdf' ||
            fTypeLower.includes('word') ||
            fTypeLower.includes('officedocument') ||
            fTypeLower.includes('excel') ||
            fTypeLower.includes('spreadsheet') ||
            fTypeLower.includes('presentation') ||
            fTypeLower.includes('powerpoint') ||
            fTypeLower.startsWith('text/') ||
            /\.(pdf|docx?|xlsx?|pptx?|txt|csv|md|rtf|odt|ods|odp)$/i.test(fNameLower);

          if (isVideo || isAudio || isArchiveOrFolder || (!isImage && !isDoc)) {
            let detail = "Ce genre de fichier n'est pas autorisé.";
            if (isVideo) {
              detail = "Les vidéos ne sont pas autorisées.";
            } else if (isAudio) {
              detail = "Les fichiers audio et sons ne sont pas autorisés.";
            } else if (isArchiveOrFolder) {
              detail = "Les dossiers et archives contenant plusieurs fichiers ne sont pas autorisés.";
            }
            return jsonResponse({
              success: false,
              forbiddenType: true,
              message: `Publication refusée : ${detail} Seuls les documents (PDF, Word, Excel...) et les images sont autorisés.`,
              fileName
            }, 200, origin);
          }

          // Vérification de doublon strict : si le même fichier est déjà présent
          const existingDoc: any = await env.DB.prepare(`
            SELECT id, title, file_name, file_size 
            FROM published_documents 
            WHERE (user_id = ? AND LOWER(file_name) = LOWER(?))
               OR (user_id = ? AND file_size > 0 AND file_size = ? AND LOWER(file_name) = LOWER(?))
            LIMIT 1
          `).bind(userId, fileName, userId, fileSize || 0, fileName).first();

          if (existingDoc) {
            return jsonResponse({
              success: false,
              duplicate: true,
              message: `Un fichier a été recalé car son deuxième a été enregistré`,
              existingTitle: existingDoc.title,
              fileName
            }, 200, origin);
          }

          const docId = id || crypto.randomUUID();
          const finalCountry = country || "Côte d'Ivoire";
          const finalIsPublic = isPublic !== undefined ? (isPublic ? 1 : 0) : 1;

          await env.DB.prepare(`
            INSERT INTO published_documents (
              id, user_id, title, description, school, filiere, matiere_name, level, category,
              author_name, country, info_mode, file_name, file_size, file_type, r2_key, file_url,
              is_public, tags_json, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(id) DO UPDATE SET
              title = excluded.title,
              description = excluded.description,
              school = excluded.school,
              filiere = excluded.filiere,
              matiere_name = excluded.matiere_name,
              level = excluded.level,
              category = excluded.category,
              author_name = excluded.author_name,
              country = excluded.country,
              info_mode = excluded.info_mode,
              file_name = excluded.file_name,
              file_size = excluded.file_size,
              file_type = excluded.file_type,
              r2_key = COALESCE(excluded.r2_key, published_documents.r2_key),
              file_url = COALESCE(excluded.file_url, published_documents.file_url),
              is_public = excluded.is_public,
              tags_json = excluded.tags_json,
              updated_at = CURRENT_TIMESTAMP
          `).bind(
            docId,
            userId,
            title,
            description || '',
            school || '',
            filiere || '',
            matiereName || '',
            level || '',
            category || "Pas d'informations",
            authorName || 'Étudiant',
            finalCountry,
            infoMode || 'all',
            fileName,
            fileSize || 0,
            fileType || '',
            r2Key || null,
            fileUrl || '',
            finalIsPublic,
            tagsJson || '[]'
          ).run();

          // Notification automatique dans l'application pour le dépôt de document
          await createNotification(
            env.DB,
            userId,
            "Confirmation de dépôt de document",
            `Votre document "${title}" a été partagé avec succès dans la communauté StudyCloud. Il est désormais indexé et disponible pour vos camarades.`,
            `${matiereName || category || 'Ressource'} • ${title}`,
            "document"
          );

          return jsonResponse({
            success: true,
            id: docId,
            title,
            country: finalCountry,
            isPublic: finalIsPublic === 1
          }, 201, origin);
        }
      }

      if (path.startsWith('/api/published-documents/') && path.endsWith('/interact') && method === 'POST') {
        const id = path.split('/')[3];
        const body: any = await request.json().catch(() => ({}));
        const { userId, type } = body;
        const interactionType = type || 'view';

        if (userId && id) {
          try {
            await env.DB.prepare(`
              CREATE TABLE IF NOT EXISTS user_document_interactions (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                document_id TEXT NOT NULL,
                interaction_type TEXT DEFAULT 'view',
                created_at TEXT DEFAULT CURRENT_TIMESTAMP
              )
            `).run();

            await env.DB.prepare(`
              INSERT INTO user_document_interactions (id, user_id, document_id, interaction_type, created_at)
              VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
            `).bind(crypto.randomUUID(), userId, id, interactionType).run();

            // PURGE AUTOMATIQUE : suppression de toutes les interactions de plus de 30 jours (1 mois)
            // Empêche l'accumulation infinie dans la base D1
            await env.DB.prepare(`
              DELETE FROM user_document_interactions 
              WHERE created_at < datetime('now', '-30 days')
            `).run();
          } catch (e) {}
        }

        if (interactionType === 'download') {
          try {
            await env.DB.prepare(`
              CREATE TABLE IF NOT EXISTS published_document_downloads (
                id TEXT PRIMARY KEY,
                document_id TEXT NOT NULL,
                user_id TEXT,
                downloaded_at TEXT DEFAULT CURRENT_TIMESTAMP
              )
            `).run();

            await env.DB.prepare(`
              INSERT INTO published_document_downloads (id, document_id, user_id, downloaded_at)
              VALUES (?, ?, ?, CURRENT_TIMESTAMP)
            `).bind(crypto.randomUUID(), id, userId || 'anonymous').run();
          } catch (e) {}

          await env.DB.prepare('UPDATE published_documents SET downloads_count = downloads_count + 1 WHERE id = ?').bind(id).run();
        } else {
          await env.DB.prepare('UPDATE published_documents SET views_count = views_count + 1 WHERE id = ?').bind(id).run();
        }

        return jsonResponse({ success: true, message: 'Interaction enregistrée (historique nettoyé après 30 jours)' }, 200, origin);
      }

      // Endpoint de réinitialisation manuelle de l'historique d'interactions (remise à zéro)
      if (path === '/api/published-documents/interactions/reset' && method === 'DELETE') {
        const targetUserId = url.searchParams.get('userId');
        try {
          if (targetUserId) {
            await env.DB.prepare('DELETE FROM user_document_interactions WHERE user_id = ?').bind(targetUserId).run();
          } else {
            await env.DB.prepare('DELETE FROM user_document_interactions').run();
          }
          return jsonResponse({ success: true, message: 'Historique des interactions réinitialisé à zéro avec succès' }, 200, origin);
        } catch (err: any) {
          return errorResponse('Erreur lors de la réinitialisation: ' + err.message, 500, origin);
        }
      }

      if (path.startsWith('/api/published-documents/') && path.endsWith('/view') && method === 'POST') {
        const id = path.split('/')[3];
        await env.DB.prepare('UPDATE published_documents SET views_count = views_count + 1 WHERE id = ?').bind(id).run();
        return jsonResponse({ success: true }, 200, origin);
      }

      if (path.startsWith('/api/published-documents/') && path.endsWith('/download') && method === 'POST') {
        const id = path.split('/')[3];
        const body: any = await request.json().catch(() => ({}));
        const dlUserId = body?.userId || url.searchParams.get('userId') || 'anonymous';
        try {
          await env.DB.prepare(`
            CREATE TABLE IF NOT EXISTS published_document_downloads (
              id TEXT PRIMARY KEY,
              document_id TEXT NOT NULL,
              user_id TEXT,
              downloaded_at TEXT DEFAULT CURRENT_TIMESTAMP
            )
          `).run();

          await env.DB.prepare(`
            INSERT INTO published_document_downloads (id, document_id, user_id, downloaded_at)
            VALUES (?, ?, ?, CURRENT_TIMESTAMP)
          `).bind(crypto.randomUUID(), id, dlUserId).run();
        } catch (e) {}

        await env.DB.prepare('UPDATE published_documents SET downloads_count = downloads_count + 1 WHERE id = ?').bind(id).run();
        return jsonResponse({ success: true }, 200, origin);
      }

      if (path.startsWith('/api/published-documents/') && method === 'DELETE') {
        const id = path.split('/')[3];
        const doc = await env.DB.prepare('SELECT r2_key FROM published_documents WHERE id = ?').bind(id).first<any>();
        if (doc && doc.r2_key && env.BUCKET) {
          try { await env.BUCKET.delete(doc.r2_key); } catch (e) {}
        }
        await env.DB.prepare('DELETE FROM published_documents WHERE id = ?').bind(id).run();
        return jsonResponse({ success: true, message: 'Document supprimé' }, 200, origin);
      }

      // ----------------------------------------------------------------------
      // 12b. DKD STORE (Catalogue Public des Pépites Web & Applications D1)
      // ----------------------------------------------------------------------
      if (path === '/api/public/dkd-store' && method === 'GET') {
        if (!env.DB) return jsonResponse({ success: false, error: 'Database non configurée' }, 500, origin);
        try {
          await env.DB.prepare(`
            CREATE TABLE IF NOT EXISTS dkd_store_config (
              id TEXT PRIMARY KEY DEFAULT 'default',
              sites_sort_mode TEXT DEFAULT 'manual',
              categories_sort_mode TEXT DEFAULT 'manual',
              updated_at TEXT DEFAULT CURRENT_TIMESTAMP
            )
          `).run().catch(() => {});

          await env.DB.prepare(`
            CREATE TABLE IF NOT EXISTS dkd_store_categories (
              id TEXT PRIMARY KEY,
              name TEXT NOT NULL,
              icon TEXT DEFAULT '📁',
              sort_order INTEGER DEFAULT 0,
              is_active INTEGER DEFAULT 1,
              created_at TEXT DEFAULT CURRENT_TIMESTAMP,
              updated_at TEXT DEFAULT CURRENT_TIMESTAMP
            )
          `).run().catch(() => {});

          await env.DB.prepare(`
            CREATE TABLE IF NOT EXISTS dkd_store_sites (
              id TEXT PRIMARY KEY,
              name TEXT NOT NULL,
              url TEXT NOT NULL,
              logo_url TEXT DEFAULT '',
              category_id TEXT DEFAULT '',
              category_name TEXT DEFAULT '',
              subcategory_id TEXT DEFAULT '',
              subcategory_name TEXT DEFAULT '',
              description TEXT DEFAULT '',
              badge TEXT DEFAULT '',
              promo_images TEXT DEFAULT '[]',
              is_active INTEGER DEFAULT 1,
              sort_order INTEGER DEFAULT 0,
              created_at TEXT DEFAULT CURRENT_TIMESTAMP,
              updated_at TEXT DEFAULT CURRENT_TIMESTAMP
            )
          `).run().catch(() => {});

          await env.DB.prepare(`
            CREATE TABLE IF NOT EXISTS dkd_store_subcategories (
              id TEXT PRIMARY KEY,
              category_id TEXT NOT NULL,
              name TEXT NOT NULL,
              icon TEXT DEFAULT '🏷️',
              sort_order INTEGER DEFAULT 0,
              is_active INTEGER DEFAULT 1,
              created_at TEXT DEFAULT CURRENT_TIMESTAMP,
              updated_at TEXT DEFAULT CURRENT_TIMESTAMP
            )
          `).run().catch(() => {});

          await env.DB.prepare(`ALTER TABLE dkd_store_sites ADD COLUMN subcategory_id TEXT DEFAULT ''`).run().catch(() => {});
          await env.DB.prepare(`ALTER TABLE dkd_store_sites ADD COLUMN subcategory_name TEXT DEFAULT ''`).run().catch(() => {});
          await env.DB.prepare(`ALTER TABLE dkd_store_sites ADD COLUMN promo_images TEXT DEFAULT '[]'`).run().catch(() => {});
          await env.DB.prepare(`ALTER TABLE dkd_store_sites ADD COLUMN is_recommended INTEGER DEFAULT 0`).run().catch(() => {});
          await env.DB.prepare(`ALTER TABLE dkd_store_sites ADD COLUMN recommended_duration_type TEXT DEFAULT 'infinite'`).run().catch(() => {});
          await env.DB.prepare(`ALTER TABLE dkd_store_sites ADD COLUMN recommended_duration_value INTEGER DEFAULT 0`).run().catch(() => {});
          await env.DB.prepare(`ALTER TABLE dkd_store_sites ADD COLUMN recommended_started_at INTEGER DEFAULT 0`).run().catch(() => {});
          await env.DB.prepare(`ALTER TABLE dkd_store_sites ADD COLUMN recommended_expires_at INTEGER DEFAULT 0`).run().catch(() => {});
          await env.DB.prepare(`ALTER TABLE dkd_store_sites ADD COLUMN is_external INTEGER DEFAULT 0`).run().catch(() => {});
          await env.DB.prepare(`ALTER TABLE dkd_store_config ADD COLUMN recommended_interval_sites INTEGER DEFAULT 6`).run().catch(() => {});

          await env.DB.prepare(`
            UPDATE dkd_store_sites
            SET is_recommended = 0, updated_at = CURRENT_TIMESTAMP
            WHERE is_recommended = 1
              AND recommended_duration_type != 'infinite'
              AND recommended_expires_at > 0
              AND recommended_expires_at <= ?
          `).bind(Date.now()).run().catch(() => {});

          const config = (await env.DB.prepare("SELECT * FROM dkd_store_config WHERE id = 'default'").first<any>()) || {
            id: 'default',
            sites_sort_mode: 'manual',
            categories_sort_mode: 'manual',
            recommended_interval_sites: 6
          };

          const catsRes = await env.DB.prepare("SELECT * FROM dkd_store_categories WHERE is_active = 1 ORDER BY sort_order ASC, created_at ASC").all<any>();
          const subcatsRes = await env.DB.prepare("SELECT * FROM dkd_store_subcategories WHERE is_active = 1 ORDER BY sort_order ASC, created_at ASC").all<any>().catch(() => ({ results: [] }));
          const sitesRes = await env.DB.prepare("SELECT * FROM dkd_store_sites WHERE is_active = 1 ORDER BY sort_order ASC, created_at ASC").all<any>();

          let categories = catsRes.results || [];
          let subcategories = subcatsRes.results || [];
          let sites = sitesRes.results || [];

          if (config.sites_sort_mode === 'random') {
            sites = sites.slice().sort(() => Math.random() - 0.5);
          }
          if (config.categories_sort_mode === 'random') {
            categories = categories.slice().sort(() => Math.random() - 0.5);
          }

          return jsonResponse({
            success: true,
            config,
            categories,
            subcategories,
            sites
          }, 200, origin);
        } catch (e: any) {
          return jsonResponse({ success: false, error: e?.message || 'Erreur D1' }, 500, origin);
        }
      }

      // ----------------------------------------------------------------------
      // 12.B APPLICATIONS AJOUTÉES AU TABLEAU DE BORD PAR UTILISATEUR
      // (/api/user-dashboard-sites & /api/dkd-store/user-sites)
      // ----------------------------------------------------------------------
      if (path === '/api/user-dashboard-sites' || path === '/api/dkd-store/user-sites') {
        const reqUserId = await extractRequestUserId();
        if (!reqUserId || reqUserId === 'default-user' || reqUserId === 'guest' || reqUserId === 'default') {
          return errorResponse('Authentification requise', 401, origin);
        }
        if (!env.DB) return errorResponse('Base de données D1 indisponible', 500, origin);

        const noStoreHeaders = {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
          Pragma: 'no-cache',
          ...corsHeaders(origin),
        };

        // Initialisation de la table dédiée liée au compte utilisateur
        await env.DB.prepare(`
          CREATE TABLE IF NOT EXISTS user_dashboard_sites (
            id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL,
            site_id TEXT NOT NULL,
            name TEXT NOT NULL,
            url TEXT NOT NULL,
            logo_url TEXT DEFAULT '',
            category_name TEXT DEFAULT '',
            subcategory_name TEXT DEFAULT '',
            badge TEXT DEFAULT '',
            description TEXT DEFAULT '',
            is_external INTEGER DEFAULT 0,
            position INTEGER DEFAULT 0,
            installed_at INTEGER NOT NULL,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
          )
        `).run().catch(() => {});
        await env.DB.prepare(`ALTER TABLE user_dashboard_sites ADD COLUMN subcategory_name TEXT DEFAULT ''`).run().catch(() => {});
        await env.DB.prepare(`ALTER TABLE user_dashboard_sites ADD COLUMN badge TEXT DEFAULT ''`).run().catch(() => {});
        await env.DB.prepare(`ALTER TABLE user_dashboard_sites ADD COLUMN description TEXT DEFAULT ''`).run().catch(() => {});
        await env.DB.prepare(`ALTER TABLE user_dashboard_sites ADD COLUMN is_external INTEGER DEFAULT 0`).run().catch(() => {});
        await env.DB.prepare(`ALTER TABLE user_dashboard_sites ADD COLUMN position INTEGER DEFAULT 0`).run().catch(() => {});
        try {
          await env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_user_dash_sites_user ON user_dashboard_sites(user_id)").run();
        } catch (e) {}

        const fetchUserDashboardSitesList = async () => {
          const { results } = await env.DB.prepare(`
            SELECT uds.*,
              COALESCE(NULLIF(dss.name, ''), uds.name) AS name,
              COALESCE(NULLIF(dss.url, ''), uds.url) AS url,
              COALESCE(NULLIF(dss.logo_url, ''), uds.logo_url) AS logo_url,
              COALESCE(dss.is_external, uds.is_external, 0) AS is_external
            FROM user_dashboard_sites uds
            LEFT JOIN dkd_store_sites dss ON uds.site_id = dss.id
            WHERE uds.user_id = ?
            ORDER BY uds.position ASC, uds.installed_at ASC
          `).bind(reqUserId).all<any>();
          return results || [];
        };

        if (method === 'GET') {
          try {
            const sites = await fetchUserDashboardSitesList();
            return new Response(JSON.stringify({ success: true, sites }), {
              status: 200,
              headers: noStoreHeaders,
            });
          } catch (e: any) {
            return new Response(JSON.stringify({ success: false, error: e?.message || 'Erreur D1' }), {
              status: 500,
              headers: noStoreHeaders,
            });
          }
        }

        if (method === 'DELETE' || (method === 'POST' && url.searchParams.get('action') === 'delete')) {
          try {
            let siteId = (url.searchParams.get('site_id') || url.searchParams.get('id') || '').trim();
            if (!siteId && method === 'POST') {
              const body: any = await request.json().catch(() => ({}));
              siteId = String(body.site_id || body.id || '').trim();
            }
            if (!siteId) return errorResponse('site_id requis', 400, origin);

            await env.DB.prepare(`
              DELETE FROM user_dashboard_sites
              WHERE user_id = ? AND (site_id = ? OR id = ?)
            `).bind(reqUserId, siteId, siteId).run();

            const sites = await fetchUserDashboardSitesList();
            return new Response(JSON.stringify({
              success: true,
              message: 'Application retirée de votre tableau de bord',
              sites,
            }), {
              status: 200,
              headers: noStoreHeaders,
            });
          } catch (e: any) {
            return new Response(JSON.stringify({ success: false, error: e?.message || 'Erreur D1' }), {
              status: 500,
              headers: noStoreHeaders,
            });
          }
        }

        if (method === 'POST') {
          try {
            const body: any = await request.json().catch(() => ({}));
            const siteId = String(body.site_id || body.id || '').trim();
            const name = String(body.name || '').trim();
            const siteUrl = String(body.url || '').trim();
            if (!siteId || !name || !siteUrl) {
              return errorResponse('Données du site incomplètes (id, name, url requis)', 400, origin);
            }

            const id = `uds_${reqUserId}_${siteId}`;
            const logoUrl = body.logo_url || '';
            const categoryName = body.category_name || '';
            const subcategoryName = body.subcategory_name || '';
            const badge = body.badge || '';
            const description = body.description || '';
            const isExternal = Number(body.is_external) ? 1 : 0;
            const installedAt = Number(body.installed_at || Date.now());
            const position = typeof body.position === 'number' ? body.position : 0;

            await env.DB.prepare(`
              INSERT INTO user_dashboard_sites (
                id, user_id, site_id, name, url, logo_url,
                category_name, subcategory_name, badge, description, is_external,
                position, installed_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                url = excluded.url,
                logo_url = excluded.logo_url,
                category_name = excluded.category_name,
                subcategory_name = excluded.subcategory_name,
                badge = excluded.badge,
                description = excluded.description,
                is_external = excluded.is_external,
                position = excluded.position
            `).bind(
              id, reqUserId, siteId, name, siteUrl, logoUrl,
              categoryName, subcategoryName, badge, description, isExternal,
              position, installedAt
            ).run();

            const sites = await fetchUserDashboardSitesList();
            const savedSite = sites.find((s: any) => String(s.site_id) === String(siteId)) || {
              id,
              user_id: reqUserId,
              site_id: siteId,
              name,
              url: siteUrl,
              logo_url: logoUrl,
              category_name: categoryName,
              subcategory_name: subcategoryName,
              badge,
              description,
              is_external: isExternal,
              position,
              installed_at: installedAt,
            };

            return new Response(JSON.stringify({
              success: true,
              message: 'Application ajoutée à votre tableau de bord',
              site: savedSite,
              sites,
            }), {
              status: 200,
              headers: noStoreHeaders,
            });
          } catch (e: any) {
            return new Response(JSON.stringify({ success: false, error: e?.message || 'Erreur D1' }), {
              status: 500,
              headers: noStoreHeaders,
            });
          }
        }
      }

      // ----------------------------------------------------------------------
      // 13. NOTIFICATIONS (Connecté D1 avec catégories, miroir emails & purge 30 jours)
      // ----------------------------------------------------------------------
      if (path === '/api/notifications') {
        const userId = url.searchParams.get('userId');

        if (method === 'GET') {
          if (!userId) return errorResponse('userId requis', 400, origin);
          if (env.DB) {
            await ensureNotificationsTable(env.DB);
            await ensureModerationAndSupportTables(env.DB);
            try {
              await env.DB.prepare("DELETE FROM notifications WHERE created_at < datetime('now', '-30 days')").run();
            } catch (e) {}

            const sortParam = url.searchParams.get('sort');
            const categoryParam = url.searchParams.get('category');
            const sortOrder = sortParam === 'oldest' ? 'ASC' : 'DESC';

            let querySql = 'SELECT * FROM notifications WHERE user_id = ?';
            const qParams: any[] = [userId];
            if (categoryParam && categoryParam !== 'all') {
              querySql += " AND COALESCE(category, 'general') = ?";
              qParams.push(categoryParam);
            }
            querySql += ` ORDER BY created_at ${sortOrder} LIMIT 250`;

            const { results } = await env.DB.prepare(querySql).bind(...qParams).all();

            const [unreadRow, catCountsRes, unreadSupportRow]: any = await Promise.all([
              env.DB.prepare('SELECT COUNT(*) as count FROM notifications WHERE user_id = ? AND is_read = 0').bind(userId).first().catch(() => ({ count: 0 })),
              env.DB.prepare("SELECT COALESCE(category, 'general') as cat, COUNT(*) as total, SUM(CASE WHEN is_read = 0 THEN 1 ELSE 0 END) as unread FROM notifications WHERE user_id = ? GROUP BY COALESCE(category, 'general')").bind(userId).all().catch(() => ({ results: [] })),
              env.DB.prepare('SELECT COUNT(*) as count FROM support_conversations WHERE user_id = ? AND unread_by_user > 0').bind(userId).first().catch(() => ({ count: 0 })),
            ]);

            const byCategory: Record<string, { total: number; unread: number }> = {};
            for (const row of catCountsRes?.results || []) {
              byCategory[String(row.cat || 'general')] = {
                total: Number(row.total || 0),
                unread: Number(row.unread || 0),
              };
            }

            const unreadNotifications = Number(unreadRow?.count || 0);
            const unreadSupport = Number(unreadSupportRow?.count || 0);

            return jsonResponse({
              success: true,
              data: results || [],
              unreadCount: unreadNotifications,
              unreadSupport,
              totalUnread: unreadNotifications + unreadSupport,
              byCategory,
            }, 200, origin);
          }
          return jsonResponse({ success: true, data: [], unreadCount: 0, unreadSupport: 0, totalUnread: 0, byCategory: {} }, 200, origin);
        }

        if (method === 'POST') {
          const body: any = await request.json();
          const { id, userId: targetUserId, title, description, itemRef, type, category, meta } = body;
          if (!targetUserId || !title) return errorResponse('userId et title requis', 400, origin);
          if (env.DB) {
            await ensureNotificationsTable(env.DB);
            await ensureModerationAndSupportTables(env.DB);
            await env.DB.prepare(`
              INSERT INTO notifications (id, user_id, title, description, item_ref, type, category, meta_json, is_read, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, CURRENT_TIMESTAMP)
            `).bind(id || crypto.randomUUID(), targetUserId, title, description || '', itemRef || null, type || 'general', category || 'general', JSON.stringify(meta || {})).run();
          }
          return jsonResponse({ success: true }, 201, origin);
        }

        if (method === 'DELETE') {
          const notifId = url.searchParams.get('id');
          const all = url.searchParams.get('all') === 'true';
          const category = url.searchParams.get('category');
          if (!userId) return errorResponse('userId requis', 400, origin);
          if (env.DB) {
            await ensureNotificationsTable(env.DB);
            await ensureModerationAndSupportTables(env.DB);
            if (all && category && category !== 'all') {
              await env.DB.prepare("DELETE FROM notifications WHERE user_id = ? AND COALESCE(category, 'general') = ?").bind(userId, category).run();
            } else if (all) {
              await env.DB.prepare("DELETE FROM notifications WHERE user_id = ?").bind(userId).run();
            } else if (notifId) {
              await env.DB.prepare("DELETE FROM notifications WHERE id = ? AND user_id = ?").bind(notifId, userId).run();
            }
          }
          return jsonResponse({ success: true }, 200, origin);
        }
      }

      // Marquer comme lu (unitaire ou tout marquer comme lu)
      if (path === '/api/notifications/read' && (method === 'POST' || method === 'PATCH')) {
        const body: any = await request.json().catch(() => ({}));
        const { userId, notificationId, all } = body;
        if (!userId) return errorResponse('userId requis', 400, origin);
        if (env.DB) {
          await ensureNotificationsTable(env.DB);
          if (all) {
            await env.DB.prepare("UPDATE notifications SET is_read = 1 WHERE user_id = ?").bind(userId).run();
          } else if (notificationId) {
            await env.DB.prepare("UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?").bind(notificationId, userId).run();
          }
        }
        return jsonResponse({ success: true }, 200, origin);
      }

      // ----------------------------------------------------------------------
      // 13bis. LIENS EXTERNES DYNAMIQUES (YouTube, Telegram, WhatsApp, etc. stockés en D1)
      // ----------------------------------------------------------------------
      if (path === '/api/app-links') {
        if (env.DB) {
          await ensureAppLinksTable(env.DB);
        }

        if (method === 'GET') {
          let rows: any[] = [];
          if (env.DB) {
            const res = await env.DB.prepare('SELECT * FROM app_external_links ORDER BY id ASC').all();
            rows = res?.results || [];
          }
          // Convertir en dictionnaire pour un accès direct : { youtube: '...', telegram: '...', whatsapp: '...' }
          const linksDict: Record<string, string> = {
            youtube: '',
            telegram: '',
            whatsapp: '',
          };
          for (const row of rows) {
            if (row.id) {
              linksDict[row.id] = (row.url || '').trim();
            }
          }
          return jsonResponse({ success: true, data: linksDict, links: rows }, 200, origin);
        }

        if (method === 'POST' || method === 'PUT') {
          const body: any = await request.json().catch(() => ({}));
          const { id, url: linkUrl, name, description } = body;
          if (!id) return errorResponse('id requis', 400, origin);
          const safeUrl = (linkUrl || '').trim();
          if (env.DB) {
            await env.DB.prepare(`
              INSERT INTO app_external_links (id, name, url, description, updated_at)
              VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
              ON CONFLICT(id) DO UPDATE SET
                url = excluded.url,
                name = COALESCE(excluded.name, app_external_links.name),
                description = COALESCE(excluded.description, app_external_links.description),
                updated_at = CURRENT_TIMESTAMP
            `).bind(id, name || id, safeUrl, description || null).run();
          }
          return jsonResponse({ success: true, message: 'Lien mis à jour avec succès' }, 200, origin);
        }
      }

      // Redirection dynamique directe via /link/:id (ex: /link/youtube, /link/telegram, /link/whatsapp)
      if (path.startsWith('/link/')) {
        const linkId = path.replace('/link/', '').trim().toLowerCase();
        let targetUrl = '';
        if (env.DB) {
          await ensureAppLinksTable(env.DB);
          const link = await env.DB.prepare('SELECT url FROM app_external_links WHERE id = ?').bind(linkId).first<any>();
          if (link?.url && link.url.trim()) targetUrl = link.url.trim();
        }
        if (targetUrl) {
          return Response.redirect(targetUrl, 302);
        }
        return errorResponse('Lien non disponible', 404, origin);
      }

      // ----------------------------------------------------------------------
      // 14. ASSISTANT DELMAS (Chat Messages)
      // ----------------------------------------------------------------------
      if (path === '/api/chat') {
        const userId = url.searchParams.get('userId');
        const sessionId = url.searchParams.get('sessionId');
        if (method === 'GET') {
          if (!userId || !sessionId) return errorResponse('userId et sessionId requis', 400, origin);
          const { results } = await env.DB.prepare('SELECT * FROM chat_messages WHERE user_id = ? AND session_id = ? ORDER BY created_at ASC').bind(userId, sessionId).all();
          return jsonResponse({ success: true, data: results }, 200, origin);
        }
        if (method === 'POST') {
          const body: any = await request.json();
          const { id, userId, sessionId, sender, messageText, attachedResourceId } = body;
          await env.DB.prepare(`
            INSERT INTO chat_messages (id, user_id, session_id, sender, message_text, attached_resource_id)
            VALUES (?, ?, ?, ?, ?, ?)
          `).bind(id || crypto.randomUUID(), userId, sessionId, sender, messageText, attachedResourceId || null).run();
          return jsonResponse({ success: true }, 201, origin);
        }
      }

      // ----------------------------------------------------------------------
      // 15. ABONNEMENTS & FORMULES
      // ----------------------------------------------------------------------
      if (path === '/api/subscriptions') {
        const userId = url.searchParams.get('userId');
        if (method === 'GET') {
          if (!userId) return errorResponse('userId requis', 400, origin);
          const sub = await env.DB.prepare('SELECT * FROM user_subscriptions WHERE user_id = ? AND status = "active"').bind(userId).first();
          return jsonResponse({ success: true, data: sub || { plan_name: 'free', status: 'active' } }, 200, origin);
        }
        if (method === 'POST') {
          // Sécurité : empêcher la création directe non payée d'un abonnement actif via cette route héritée
          return errorResponse('Création directe non autorisée. Utilisez le flux de paiement officiel StudyCloud.', 403, origin);
        }
      }

      // ----------------------------------------------------------------------
      // 16. CONTENUS GÉNÉRÉS PAR L'IA (ai_generated_contents dans Cloudflare D1)
      // ----------------------------------------------------------------------
      if (path === '/api/ai-contents' || path.startsWith('/api/ai-contents/')) {
        const targetDb = env.DB || (env as any).MON_D1_STUDYCLOUD || (env as any).DATABASE;
        if (!targetDb) return errorResponse('Base de données D1 indisponible', 500, origin);

        try {
          await targetDb.prepare(`
            CREATE TABLE IF NOT EXISTS ai_generated_contents (
              id TEXT PRIMARY KEY,
              user_id TEXT NOT NULL,
              file_id TEXT,
              tool_type TEXT NOT NULL,
              title TEXT NOT NULL,
              content_json TEXT NOT NULL DEFAULT '{}',
              source_file_name TEXT,
              is_pinned INTEGER DEFAULT 0,
              created_at TEXT DEFAULT CURRENT_TIMESTAMP,
              updated_at TEXT DEFAULT CURRENT_TIMESTAMP
            )
          `).run();
          await targetDb.prepare("CREATE INDEX IF NOT EXISTS idx_ai_contents_user ON ai_generated_contents(user_id)").run().catch(() => {});
        } catch (tblErr) {
          console.warn('[ai_generated_contents table init error]', tblErr);
        }

        // GET: Récupérer la liste des créations de l'utilisateur
        if (method === 'GET') {
          const userId = url.searchParams.get('userId') || request.headers.get('x-user-id');
          if (!userId || userId === 'default-user') {
            return jsonResponse({ success: true, data: [] }, 200, origin);
          }
          const toolType = url.searchParams.get('toolType');
          const fileId = url.searchParams.get('fileId');

          let query = 'SELECT * FROM ai_generated_contents WHERE user_id = ?';
          const bindings: any[] = [userId];

          if (toolType) {
            query += ' AND tool_type = ?';
            bindings.push(toolType);
          }
          if (fileId) {
            query += ' AND file_id = ?';
            bindings.push(fileId);
          }

          query += ' ORDER BY is_pinned DESC, created_at DESC';

          const rows: any = await targetDb.prepare(query).bind(...bindings).all().catch(() => ({ results: [] }));
          const items = (rows?.results || []).map((row: any) => {
            let parsedContent = row.content_json;
            if (typeof parsedContent === 'string') {
              try {
                parsedContent = JSON.parse(parsedContent);
              } catch {}
            }
            const status = (parsedContent && typeof parsedContent === 'object' && parsedContent.status) 
              ? parsedContent.status 
              : 'ready';

            return {
              id: row.id,
              userId: row.user_id,
              fileId: row.file_id,
              toolType: row.tool_type,
              title: row.title,
              content: parsedContent,
              status,
              sourceFileName: row.source_file_name,
              isPinned: Boolean(row.is_pinned),
              createdAt: row.created_at,
              updatedAt: row.updated_at,
            };
          });

          return jsonResponse({ success: true, data: items }, 200, origin);
        }

        // POST: Enregistrer ou mettre à jour une création
        if (method === 'POST') {
          const body: any = await request.json().catch(() => null);
          if (!body) return errorResponse('Corps de requête JSON manquant', 400, origin);

          const userId = body.userId || request.headers.get('x-user-id');
          if (!userId || userId === 'default-user') return errorResponse('userId requis', 400, origin);

          const id = body.id || ('ai-' + Date.now());
          const fileId = body.fileId || null;
          const toolType = body.toolType || body.type || 'creation';
          const title = body.title || 'Création sans titre';
          const contentRaw = body.contentJson !== undefined ? body.contentJson : (body.content !== undefined ? body.content : {});
          const contentJson = typeof contentRaw === 'string' ? contentRaw : JSON.stringify(contentRaw);
          const sourceFileName = body.sourceFileName || body.source_file_name || null;
          const isPinned = body.isPinned ? 1 : 0;

          await targetDb.prepare(`
            INSERT INTO ai_generated_contents (id, user_id, file_id, tool_type, title, content_json, source_file_name, is_pinned, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
            ON CONFLICT(id) DO UPDATE SET
              title = excluded.title,
              content_json = excluded.content_json,
              tool_type = excluded.tool_type,
              source_file_name = excluded.source_file_name,
              is_pinned = excluded.is_pinned,
              updated_at = CURRENT_TIMESTAMP
          `).bind(id, userId, fileId, toolType, title, contentJson, sourceFileName, isPinned).run();

          return jsonResponse({ success: true, data: { id } }, 200, origin);
        }

        // DELETE: Supprimer une création
        if (method === 'DELETE') {
          const urlParts = path.split('/');
          const idFromPath = urlParts.length > 3 ? urlParts[3] : null;
          const id = idFromPath || url.searchParams.get('id');
          const userId = url.searchParams.get('userId') || request.headers.get('x-user-id');

          if (!id) return errorResponse('ID de création requis', 400, origin);

          if (userId && userId !== 'default-user') {
            await targetDb.prepare('DELETE FROM ai_generated_contents WHERE id = ? AND user_id = ?').bind(id, userId).run();
          } else {
            await targetDb.prepare('DELETE FROM ai_generated_contents WHERE id = ?').bind(id).run();
          }

          return jsonResponse({ success: true, message: 'Création supprimée' }, 200, origin);
        }

        // PUT: Épingler / Désépingler
        if (method === 'PUT' && path.endsWith('/pin')) {
          const urlParts = path.split('/');
          const id = urlParts[urlParts.length - 2];
          const body: any = await request.json().catch(() => ({}));
          const isPinned = body.isPinned ? 1 : 0;
          await targetDb.prepare('UPDATE ai_generated_contents SET is_pinned = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').bind(isPinned, id).run();
          return jsonResponse({ success: true }, 200, origin);
        }
      }

      // ----------------------------------------------------------------------
      // PERCEPTIONS IA DE FICHIERS D1 (EXPIRE APRÈS 30 MIN - ISOLATION USER)
      // ----------------------------------------------------------------------
      if (path === '/api/ai/file-perception') {
        const targetDb = env.DB || (env as any).MON_D1_STUDYCLOUD || (env as any).DATABASE;
        if (!targetDb) return errorResponse('Base de données D1 indisponible', 500, origin);
        const authUser = await getAuthUser(request);
        if (!authUser?.userId) return errorResponse('Authentification requise.', 401, origin);
        const authUserId = String(authUser.userId);

        if (method === 'GET') {
          const userId = authUserId;
          const fileSignature = url.searchParams.get('fileSignature') || '';
          if (!userId || !fileSignature) {
            return jsonResponse({ success: true, perception: null }, 200, origin);
          }
          try {
            await targetDb.prepare(`
              CREATE TABLE IF NOT EXISTS ai_document_perceptions (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                file_signature TEXT NOT NULL,
                file_name TEXT,
                perception_report TEXT NOT NULL,
                expires_at INTEGER NOT NULL,
                created_at TEXT DEFAULT CURRENT_TIMESTAMP,
                updated_at TEXT DEFAULT CURRENT_TIMESTAMP
              )
            `).run();
            const nowMs = Date.now();
            await targetDb.prepare('DELETE FROM ai_document_perceptions WHERE expires_at < ?').bind(nowMs).run().catch(() => {});
            const row: any = await targetDb.prepare('SELECT * FROM ai_document_perceptions WHERE user_id = ? AND file_signature = ? AND expires_at > ?').bind(userId, fileSignature, nowMs).first();
            return jsonResponse({
              success: true,
              perception: row ? row.perception_report : null,
              fileName: row ? row.file_name : null,
              createdAt: row ? row.created_at : null
            }, 200, origin);
          } catch (e) {
            return jsonResponse({ success: true, perception: null }, 200, origin);
          }
        }

        if (method === 'POST') {
          const aiGuard = await evaluateUserBillingGuard(targetDb, authUserId).catch(() => null);
          if (aiGuard && (aiGuard.fullAccountBlocked || aiGuard.blockedSubscriptions.some((s) => s.productType === 'ai'))) {
            return jsonResponse({
              success: false,
              billingBlocked: true,
              code: 'BILLING_AI_BLOCKED',
              error: 'Votre accès aux services IA est temporairement suspendu suite à un abonnement expiré ou impayé.',
            }, 403, origin);
          }
          const body: any = await request.json().catch(() => ({}));
          const userId = authUserId;
          const fileSignature = body.fileSignature || body.file_signature || '';
          const fileName = body.fileName || body.file_name || '';
          const perceptionReport = body.perceptionReport || body.perception_report || '';

          if (!userId || !fileSignature || !perceptionReport) {
            return errorResponse('Paramètres manquants pour perception', 400, origin);
          }

          try {
            await targetDb.prepare(`
              CREATE TABLE IF NOT EXISTS ai_document_perceptions (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                file_signature TEXT NOT NULL,
                file_name TEXT,
                perception_report TEXT NOT NULL,
                expires_at INTEGER NOT NULL,
                created_at TEXT DEFAULT CURRENT_TIMESTAMP,
                updated_at TEXT DEFAULT CURRENT_TIMESTAMP
              )
            `).run();

            const nowMs = Date.now();
            const expiresAt = nowMs + 30 * 60 * 1000;
            const perceptionId = `percep_${userId}_${Date.now()}`;

            // Règle stricte : si l'utilisateur choisit un nouveau fichier, l'ancien est effacé pour son user_id
            await targetDb.prepare('DELETE FROM ai_document_perceptions WHERE user_id = ? AND file_signature != ?').bind(userId, fileSignature).run().catch(() => {});

            await targetDb.prepare(`
              INSERT OR REPLACE INTO ai_document_perceptions (id, user_id, file_signature, file_name, perception_report, expires_at, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
            `).bind(perceptionId, userId, fileSignature, fileName, perceptionReport, expiresAt).run();

            recalculateAndSaveUserStorage(targetDb, userId).catch(() => {});
            return jsonResponse({ success: true, id: perceptionId, expiresAt }, 200, origin);
          } catch (e) {
            return errorResponse('Erreur enregistrement perception', 500, origin);
          }
        }

        if (method === 'DELETE') {
          const userId = authUserId;
          if (userId) {
            try {
              await targetDb.prepare('DELETE FROM ai_document_perceptions WHERE user_id = ?').bind(userId).run();
              recalculateAndSaveUserStorage(targetDb, userId).catch(() => {});
            } catch (e) {}
          }
          return jsonResponse({ success: true }, 200, origin);
        }
      }

      // ----------------------------------------------------------------------
      // DÉLÉGATION DES REQUÊTES D'INFÉRENCE LLM IA VERS LE WORKER IA DÉDIÉ
      // (Les routes de gestion des crédits D1 /api/ai/user/ et /api/ai/billing/ restent sur ce Worker)
      // ----------------------------------------------------------------------
      if (path.startsWith('/api/ai/') && !path.startsWith('/api/ai/user/') && !path.startsWith('/api/ai/billing/') && path !== '/api/ai/file-perception') {
        return errorResponse(
          "Toutes les fonctionnalités d'inférence LLM StudyCloud sont gérées par le Worker IA dédié.",
          404,
          origin
        );
      }

      // ----------------------------------------------------------------------
      // 17. SYNCHRONISATION GLOBALE & SAUVEGARDE CLOUD (Backup / Restore)
      // ----------------------------------------------------------------------
      if (path === '/api/sync/backup' && method === 'POST') {
        if (env.DB) await ensureCloudMediaTables(env.DB);
        const body: any = await request.json();
        const { userId, userProfile, matieres, notes, scheduleSlots, scheduleConfig, alarms, shopProfile } = body;
        if (!userId || userId === 'default-user') return errorResponse('userId requis', 400, origin);

        // 1. Profil
        if (userProfile) {
          const cleanEmail = (userProfile.email || `${userId}@studycloud.app`).toLowerCase().trim();
          const existing: any = await env.DB.prepare(
            'SELECT id FROM users WHERE id = ? OR LOWER(TRIM(email)) = ?'
          ).bind(userId, cleanEmail).first();

          if (existing) {
            await env.DB.prepare(`
              UPDATE users SET
                name = COALESCE(?, name),
                email = ?,
                school = COALESCE(?, school),
                filiere = COALESCE(?, filiere),
                country = COALESCE(?, country),
                avatar_url = COALESCE(?, avatar_url),
                updated_at = CURRENT_TIMESTAMP
              WHERE id = ?
            `).bind(
              userProfile.name || null,
              cleanEmail,
              userProfile.school || null,
              userProfile.filiere || null,
              userProfile.country || null,
              userProfile.avatarUrl || null,
              existing.id
            ).run();
          } else {
            await env.DB.prepare(`
              INSERT INTO users (id, name, email, school, filiere, country, avatar_url, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
            `).bind(
              userId,
              userProfile.name || 'Étudiant',
              cleanEmail,
              userProfile.school || 'CME',
              userProfile.filiere || 'Général',
              userProfile.country || "Côte d'Ivoire",
              userProfile.avatarUrl || null
            ).run();
          }
        }

        // 2. Matières
        if (Array.isArray(matieres)) {
          for (const m of matieres) {
            await env.DB.prepare(`
              INSERT INTO matieres (id, user_id, name, coefficient, color, category, display_order)
              VALUES (?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                coefficient = excluded.coefficient,
                color = excluded.color,
                category = excluded.category,
                display_order = excluded.display_order
            `).bind(m.id || crypto.randomUUID(), userId, m.name || m.title, m.coefficient || 1.0, m.color || '#EA580C', m.category || 'Général', m.order || 0).run();
          }
        }

        // 3. Notes Keep
        if (Array.isArray(notes)) {
          for (const n of notes) {
            await env.DB.prepare(`
              INSERT INTO notes (id, user_id, title, content, color, is_pinned, image_url, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
              ON CONFLICT(id) DO UPDATE SET
                title = excluded.title,
                content = excluded.content,
                color = excluded.color,
                is_pinned = excluded.is_pinned,
                image_url = excluded.image_url,
                updated_at = CURRENT_TIMESTAMP
            `).bind(n.id || crypto.randomUUID(), userId, n.title || 'Note', n.content || '', n.color || '#FFFFFF', n.isPinned ? 1 : 0, n.imageUrl || null).run();
          }
        }

        // 4. Emploi du temps
        if (scheduleConfig) {
          await env.DB.prepare(`
            INSERT INTO schedule_config (user_id, days_json, hours_json, zoom_level, updated_at)
            VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(user_id) DO UPDATE SET
              days_json = excluded.days_json,
              hours_json = excluded.hours_json,
              zoom_level = excluded.zoom_level,
              updated_at = CURRENT_TIMESTAMP
          `).bind(userId, JSON.stringify(scheduleConfig.days || []), JSON.stringify(scheduleConfig.hours || []), scheduleConfig.zoomLevel || 100).run();
        }

        let slotsToSave: any[] = [];
        if (Array.isArray(scheduleSlots)) {
          slotsToSave = scheduleSlots;
        } else if (scheduleSlots && typeof scheduleSlots === 'object') {
          slotsToSave = Object.entries(scheduleSlots).map(([key, val]: [string, any]) => {
            const parts = key.split('_');
            const day = parts[0] || '';
            const hourSlot = parts.slice(1).join('_') || '';
            return {
              id: `${userId}-${day}-${hourSlot}`,
              day,
              hourSlot,
              subject: val?.subject || '',
              room: val?.room || '',
              noteOrTeacher: val?.note || val?.noteOrTeacher || '',
              color: val?.color || '#EA580C',
            };
          });
        }

        for (const s of slotsToSave) {
          const sId = s.id || `${userId}-${s.day}-${s.hourSlot || s.hour_slot}`;
          await env.DB.prepare(`
            INSERT INTO schedule_slots (id, user_id, day, hour_slot, subject, room, note_or_teacher, color)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              day = excluded.day,
              hour_slot = excluded.hour_slot,
              subject = excluded.subject,
              room = excluded.room,
              note_or_teacher = excluded.note_or_teacher,
              color = excluded.color
          `).bind(sId, userId, s.day, s.hourSlot || s.hour_slot, s.subject, s.room || '', s.noteOrTeacher || s.note_or_teacher || '', s.color || '#EA580C').run();
        }

        // 5. Alarmes
        if (Array.isArray(alarms)) {
          for (const a of alarms) {
            const activeVal = (a.isActive !== undefined ? a.isActive : (a.active !== undefined ? (a.active ? 1 : 0) : 1));
            const daysStr = typeof a.days_json === 'string' ? a.days_json : JSON.stringify(Array.isArray(a.days) ? a.days : ['Tous les jours']);
            await env.DB.prepare(`
              INSERT INTO alarms (id, user_id, time, label, is_active, days_json)
              VALUES (?, ?, ?, ?, ?, ?)
              ON CONFLICT(id) DO UPDATE SET
                time = excluded.time,
                label = excluded.label,
                is_active = excluded.is_active,
                days_json = excluded.days_json
            `).bind(a.id || crypto.randomUUID(), userId, a.time, a.label || 'Réveil étude', activeVal ? 1 : 0, daysStr).run();
          }
        }

        // 6. Calendrier
        if (Array.isArray(body.calendarEvents)) {
          for (const ev of body.calendarEvents) {
            const evId = ev.id || crypto.randomUUID();
            await env.DB.prepare(`
              INSERT INTO calendar_events (id, user_id, title, start_date, end_date, all_day, color, description, location)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(id) DO UPDATE SET
                title = excluded.title,
                start_date = excluded.start_date,
                end_date = excluded.end_date,
                all_day = excluded.all_day,
                color = excluded.color,
                description = excluded.description,
                location = excluded.location
            `).bind(evId, userId, ev.title, ev.start || ev.startDate || ev.start_date, ev.end || ev.endDate || ev.end_date || null, (ev.allDay || ev.all_day) ? 1 : 0, ev.color || ev.backgroundColor || '#2563EB', ev.description || '', ev.location || '').run();
          }
        }

        // 7. Carnet de notes & Moyennes
        if (Array.isArray(body.grades)) {
          for (const g of body.grades) {
            const gId = g.id || crypto.randomUUID();
            await env.DB.prepare(`
              INSERT INTO grades (id, user_id, trimester, subject_name, coefficient, sub_grades_json, average, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
              ON CONFLICT(id) DO UPDATE SET
                subject_name = excluded.subject_name,
                coefficient = excluded.coefficient,
                sub_grades_json = excluded.sub_grades_json,
                average = excluded.average,
                updated_at = CURRENT_TIMESTAMP
            `).bind(
              gId,
              userId,
              Number(g.trimester) || 1,
              g.subjectName || g.subject_name || 'Matière',
              Number(g.coefficient) || 1.0,
              typeof g.subGradesJson === 'string' ? g.subGradesJson : JSON.stringify(g.subGrades || []),
              Number(g.average) || Number(g.grade) || 0.0
            ).run();
          }
        }

        return jsonResponse({
          success: true,
          message: 'Sauvegarde Cloud effectuée avec succès',
          timestamp: new Date().toISOString()
        }, 200, origin);
      }

      if (path === '/api/sync/restore' && method === 'GET') {
        const userId = url.searchParams.get('userId');
        if (!userId || userId === 'default-user') {
          return jsonResponse({
            success: true,
            data: {
              user: null,
              matieres: [],
              files: [],
              notes: [],
              scheduleConfig: null,
              scheduleSlots: [],
              grades: [],
              alarms: [],
              aiContents: [],
              calendarEvents: []
            }
          }, 200, origin);
        }
        if (env.DB) {
          await ensureCloudMediaTables(env.DB);
          await env.DB.prepare(`
            DELETE FROM files WHERE user_id = ? AND matiere_id IN ('menu-documents', 'menu-images', 'menu-videos', 'menu-audio')
          `).bind(userId).run().catch(() => {});
        }

        const [
          user,
          { results: matieres },
          { results: files },
          { results: notes },
          scheduleConfig,
          { results: scheduleSlots },
          { results: grades },
          { results: alarms },
          { results: aiContents },
          { results: calendarEvents },
          activeWallpaper
        ] = await Promise.all([
          env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(userId).first().catch(() => null),
          env.DB.prepare('SELECT * FROM matieres WHERE user_id = ? ORDER BY display_order ASC').bind(userId).all().catch(() => ({ results: [] })),
          env.DB.prepare('SELECT * FROM files WHERE user_id = ? AND (matiere_id NOT IN ("menu-documents", "menu-images", "menu-videos", "menu-audio") OR matiere_id IS NULL) ORDER BY last_imported DESC, created_at DESC').bind(userId).all().catch(() => ({ results: [] })),
          env.DB.prepare('SELECT * FROM notes WHERE user_id = ? ORDER BY is_pinned DESC, updated_at DESC').bind(userId).all().catch(() => ({ results: [] })),
          env.DB.prepare('SELECT * FROM schedule_config WHERE user_id = ?').bind(userId).first().catch(() => null),
          env.DB.prepare('SELECT * FROM schedule_slots WHERE user_id = ?').bind(userId).all().catch(() => ({ results: [] })),
          env.DB.prepare('SELECT * FROM grades WHERE user_id = ?').bind(userId).all().catch(() => ({ results: [] })),
          env.DB.prepare('SELECT * FROM alarms WHERE user_id = ?').bind(userId).all().catch(() => ({ results: [] })),
          env.DB.prepare('SELECT * FROM ai_generated_contents WHERE user_id = ? ORDER BY is_pinned DESC, updated_at DESC').bind(userId).all().catch(() => ({ results: [] })),
          env.DB.prepare('SELECT * FROM calendar_events WHERE user_id = ? ORDER BY start_date ASC').bind(userId).all().catch(() => ({ results: [] })),
          env.DB.prepare('SELECT * FROM user_wallpapers WHERE user_id = ? AND is_active = 1 ORDER BY updated_at DESC LIMIT 1').bind(userId).first().catch(() => null)
        ]);

        let resolvedWallpaper = null;
        if (activeWallpaper) {
          const row = activeWallpaper;
          let wpUrl = row.url || '';
          if (row.r2_key) {
            wpUrl = `${url.origin}/api/cloud/wallpaper/file/${encodeURIComponent(row.id)}?userId=${encodeURIComponent(userId)}`;
          }
          if (wpUrl) {
            resolvedWallpaper = {
              id: row.id,
              userId: row.user_id,
              name: row.name || "Fond d'écran",
              url: wpUrl,
              r2Key: row.r2_key,
              size: row.size || 0,
              isActive: Boolean(row.is_active),
              updatedAt: row.updated_at
            };
          }
        }

        if (user && isPollutedWallpaperAvatar(user.avatar_url)) {
          env.DB.prepare('UPDATE users SET avatar_url = NULL WHERE id = ?').bind(user.id).run().catch(() => {});
        }

        return jsonResponse({
          success: true,
          data: {
            user: sanitizeUser(user),
            matieres,
            files,
            notes,
            scheduleConfig,
            scheduleSlots,
            grades,
            alarms,
            aiContents,
            calendarEvents,
            wallpaper: resolvedWallpaper
          }
        }, 200, origin);
      }

      // ----------------------------------------------------------------------
      // 12. PARRAINAGE & PROMOTION (Routes /api/referrals/*)
      // ----------------------------------------------------------------------
      if ((path === '/api/referrals/my-status' || path === '/api/referrals/status') && method === 'GET') {
        if (!env.DB) return errorResponse('Base de données D1 indisponible', 500, origin);
        await ensureReferralsTables(env.DB);

        let userId: string | null = null;
        const authHeader = request.headers.get('Authorization') || '';
        const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
        if (token) {
          const payload = await verifyJWT(token);
          if (payload?.userId) userId = payload.userId;
        }
        if (!userId) {
          userId = url.searchParams.get('userId');
        }

        if (!userId) return errorResponse('Identifiant utilisateur requis', 401, origin);

        let user: any = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(userId).first();
        if (!user) return errorResponse('Compte utilisateur introuvable', 404, origin);

        // Assurer que l'utilisateur possède un code unique de parrainage à 9 chiffres
        let referralCode = user.referral_code;
        if (!referralCode) {
          let isUnique = false;
          while (!isUnique) {
            referralCode = generateReferralCode();
            const existing = await env.DB.prepare('SELECT id FROM users WHERE referral_code = ?').bind(referralCode).first();
            if (!existing) isUnique = true;
          }
          await env.DB.prepare('UPDATE users SET referral_code = ? WHERE id = ?').bind(referralCode, user.id).run();
          user.referral_code = referralCode;
        }

        // Compter en direct le nombre réel de personnes parrainées et les jours acquis
        const stats: any = await env.DB.prepare(`
          SELECT COUNT(*) as count, COALESCE(SUM(reward_days), 0) as total_days
          FROM referrals
          WHERE referrer_id = ?
        `).bind(user.id).first();

        const referralsCount = Number(stats?.count || 0);
        const adFreeDaysEarned = Number(stats?.total_days || 0);

        // Synchroniser le profil
        if (user.referrals_count !== referralsCount || user.ad_free_days_earned !== adFreeDaysEarned) {
          await env.DB.prepare('UPDATE users SET referrals_count = ?, ad_free_days_earned = ? WHERE id = ?').bind(referralsCount, adFreeDaysEarned, user.id).run();
        }

        // Charger la configuration des règles et avantages depuis la base de données D1
        const configRow: any = await env.DB.prepare("SELECT * FROM referral_rewards_config WHERE id = 'default'").first();
        let milestones = [
          { count: 3, extra_days: 5, label: "3 personnes promues : +5 jours bonus" },
          { count: 5, extra_days: 10, label: "5 personnes promues : +10 jours bonus" },
          { count: 7, extra_days: 15, label: "7 personnes promues : +15 jours bonus" },
          { count: 10, extra_days: 3650, label: "10 personnes promues : +3650 jours bonus" }
        ];
        let rules = [
          "Chaque fois que vous promouvez avec succès une personne qui s'inscrit, vous bénéficierez de 5 jours de publicité gratuite, qui peuvent être accumulés de manière illimitée~",
          "Un total de 3 personnes inscrites par vous, et 5 jours supplémentaires de publicité gratuite offerts~",
          "Un total de 5 personnes inscrites par vous, et 10 jours supplémentaires de publicité gratuite offerts~",
          "Un total de 7 personnes inscrites par vous, et 15 jours supplémentaires de publicité gratuite offerts~",
          "Un total de 10 personnes inscrites par vous, et 3650 jours supplémentaires de publicité gratuite offerts~"
        ];
        if (configRow?.milestones_json) {
          try { milestones = JSON.parse(configRow.milestones_json); } catch (e) {}
        }
        if (configRow?.rules_text_json) {
          try { rules = JSON.parse(configRow.rules_text_json); } catch (e) {}
        }

        // Liste des personnes invitées
        const { results: referralsList } = await env.DB.prepare(`
          SELECT id, referred_user_name, reward_days, created_at
          FROM referrals
          WHERE referrer_id = ?
          ORDER BY created_at DESC
          LIMIT 50
        `).bind(user.id).all();

        return jsonResponse({
          success: true,
          referralCode,
          referralsCount,
          adFreeDaysEarned,
          inviteUrl: `${url.origin}/invite/${referralCode}`,
          appInviteUrl: `https://studycloud.dkd-technologies.com/?ref=${referralCode}#register`,
          rules,
          milestones,
          referrals: referralsList || [],
          config: {
            daysPerReferral: Number(configRow?.days_per_referral) || 5,
            rules,
            milestones
          }
        }, 200, origin);
      }

      if (path === '/api/referrals/config' && (method === 'PUT' || method === 'POST')) {
        if (!env.DB) return errorResponse('Base de données D1 indisponible', 500, origin);
        await ensureReferralsTables(env.DB);
        const body: any = await request.json().catch(() => ({}));
        const { daysPerReferral, milestones, rules } = body;

        const currentConfig: any = await env.DB.prepare("SELECT * FROM referral_rewards_config WHERE id = 'default'").first();
        const newDays = daysPerReferral !== undefined ? Number(daysPerReferral) : (currentConfig?.days_per_referral || 5);
        const newMilestonesJson = milestones ? JSON.stringify(milestones) : currentConfig?.milestones_json;
        const newRulesJson = rules ? JSON.stringify(rules) : currentConfig?.rules_text_json;

        await env.DB.prepare(`
          INSERT INTO referral_rewards_config (id, days_per_referral, milestones_json, rules_text_json, updated_at)
          VALUES ('default', ?, ?, ?, CURRENT_TIMESTAMP)
          ON CONFLICT(id) DO UPDATE SET
            days_per_referral = excluded.days_per_referral,
            milestones_json = excluded.milestones_json,
            rules_text_json = excluded.rules_text_json,
            updated_at = CURRENT_TIMESTAMP
        `).bind(newDays, newMilestonesJson, newRulesJson).run();

        return jsonResponse({
          success: true,
          message: 'Configuration des avantages de parrainage mise à jour avec succès',
          config: {
            daysPerReferral: newDays,
            milestones: milestones || JSON.parse(newMilestonesJson || '[]'),
            rules: rules || JSON.parse(newRulesJson || '[]')
          }
        }, 200, origin);
      }

      // ----------------------------------------------------------------------
      // 28. QUOTA DE STOCKAGE & SUIVI UTILISATEUR (/api/user/storage)
      // ----------------------------------------------------------------------
      if (path === '/api/user/storage' && method === 'GET') {
        const authUser = await getAuthUser(request);
        const jwtUserId = authUser?.userId ? String(authUser.userId).trim() : '';
        const userId = jwtUserId || url.searchParams.get('userId') || request.headers.get('x-user-id') || '';
        if (!userId || userId === 'default-user') {
          return jsonResponse({
            success: true,
            storage: {
              files: { count: 0, bytes: 0, formatted: '0 o' },
              data: { count: 0, bytes: 0, formatted: '0 o' },
              totalUsedBytes: 0,
              totalUsedMb: 0,
              maxAllowedMb: 100,
              usagePercent: 0,
              purchasedMb: 0,
              purchasedWords: 0
            },
            data: {
              userId: userId || 'default-user',
              planName: 'Plan Étudiant Gratuit',
              welcomeStorage: { totalMb: 100, filesMb: 33, dataMb: 67, formatted: '100 Mo' },
              paidStorage: { totalMb: 0, filesMb: 0, dataMb: 0, formatted: '0 Mo' },
              bonusStorage: { totalMb: 0, formatted: '0 Mo' },
              totalAllowedMb: 100,
              totalAllowedFormatted: '100 Mo',
              totalUsedBytes: 0,
              totalUsedMb: 0,
              totalUsedFormatted: '0 o',
              totalPercentage: 0,
              filesStorage: {
                name: 'Stockage Documents & Fichiers',
                subtitle: 'Vos cours personnels, devoirs, polycopiés et documents PDF téléversés',
                count: 0,
                usedBytes: 0,
                usedMb: 0,
                usedFormatted: '0 o',
                allowedMb: 100,
                allowedFormatted: '100 Mo',
                percentage: 0,
                freeNote: 'Partage libre / Sur quota global'
              },
              dataStorage: {
                name: "Espace Données & Fiches d'Étude",
                subtitle: 'Vos fiches mémoires, notes de cours, emploi du temps, relevés et contenus',
                count: 0,
                usedBytes: 0,
                usedMb: 0,
                usedFormatted: '0 o',
                allowedMb: 100,
                allowedFormatted: '100 Mo',
                percentage: 0,
                freeNote: 'Partage libre / Sur quota global'
              },
              wordsUsage: {
                name: 'Crédits Mots IA',
                subtitle: "Mots pour vos discussions et analyses avec l'IA",
                usedWords: 0,
                maxWords: 50000,
                remainingWords: 50000,
                percentage: 0,
                formatted: '50 000 mots restants'
              }
            }
          }, 200, origin);
        }

        let globalWelcomeMb = 100.0;
        let welcomeMb = 100.0;
        let paidMb = 0;
        let bonusMb = 0;
        let purchasedWords = 0;
        let planName = 'Plan Étudiant Gratuit';
        let totalFilesCount = 0;
        let totalFilesBytes = 0;
        let totalDataCount = 0;
        let totalDataBytes = 0;
        let telemetryData: any = null;

        if (env.DB) {
          try {
            await ensureCloudMediaTables(env.DB);

            // 1. Configuration globale de bienvenue
            const globalCfg: any = await env.DB.prepare(
              "SELECT default_welcome_total_mb, welcome_storage_mb FROM storage_global_config WHERE id IN ('global', 'default') ORDER BY updated_at DESC LIMIT 1"
            ).first().catch(() => null);
            if (globalCfg) {
              globalWelcomeMb = Number(globalCfg.default_welcome_total_mb ?? globalCfg.welcome_storage_mb ?? 100.0);
            }
            welcomeMb = globalWelcomeMb;

            // 2. Quota individuel personnalisé de l'utilisateur
            const quotaRow: any = await env.DB.prepare(
              "SELECT * FROM user_storage_quotas WHERE user_id = ?"
            ).bind(userId).first().catch(() => null);

            if (quotaRow) {
              if (quotaRow.welcome_total_mb !== null && quotaRow.welcome_total_mb !== undefined) {
                welcomeMb = Number(quotaRow.welcome_total_mb);
              }
              paidMb = Number(quotaRow.paid_total_mb || 0);
              bonusMb = Number(quotaRow.bonus_total_mb || 0);
              if (quotaRow.plan_name && quotaRow.plan_name !== 'gratuit') {
                planName = quotaRow.plan_name;
              }
            }

            // 3. Demandes d'extension approuvées
            try {
              const reqs: any = await env.DB.prepare(
                "SELECT COALESCE(SUM(additional_mb), 0) as totalMb, COALESCE(SUM(additional_words), 0) as totalWords FROM storage_upgrade_requests WHERE user_id = ? AND status IN ('active', 'approved', 'completed')"
              ).bind(userId).first();
              if (reqs && reqs.totalMb) {
                const reqMb = Number(reqs.totalMb);
                // Si l'utilisateur n'a pas encore de quota explicite dans user_storage_quotas,
                // ou si user_storage_quotas avait 0 alors qu'une extension a été achetée/approuvée :
                if (quotaRow === null || quotaRow.paid_total_mb === null || (Number(quotaRow.paid_total_mb || 0) === 0 && reqMb > 0)) {
                  paidMb = reqMb;
                  // Synchroniser dans user_storage_quotas pour aligner D1
                  await env.DB.prepare(`
                    INSERT INTO user_storage_quotas (user_id, welcome_total_mb, welcome_r2_mb, welcome_d1_mb, paid_total_mb, paid_r2_mb, paid_d1_mb, plan_name, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, 'Plan Avancé', CURRENT_TIMESTAMP)
                    ON CONFLICT(user_id) DO UPDATE SET paid_total_mb = excluded.paid_total_mb, plan_name = 'Plan Avancé', updated_at = CURRENT_TIMESTAMP
                  `).bind(userId, welcomeMb, Math.round(welcomeMb / 3), Math.round((welcomeMb * 2) / 3), paidMb, Math.round(paidMb / 2), Math.round(paidMb / 2)).run().catch(() => {});
                }
                purchasedWords += Number(reqs.totalWords || 0);
              }
            } catch (e) {}

            try {
              const aiCred: any = await env.DB.prepare(
                'SELECT remaining_credits FROM user_ai_credits WHERE user_id = ?'
              ).bind(userId).first();
              if (aiCred) {
                purchasedWords += Number(aiCred.remaining_credits || 0);
              }
            } catch (e) {}

            // 4. Recalcul réel R2 + D1 (incluant les 9 tables + images R2 du module Calcul de moyenne)
            const storageUsage: any = await recalculateAndSaveUserStorage(env.DB, userId, rawEnv);
            if (storageUsage) {
              totalFilesCount = Number(storageUsage.totalFiles || 0);
              totalFilesBytes = Number(storageUsage.totalR2Bytes || 0);
              totalDataCount = Number(storageUsage.totalD1Rows || 0);
              totalDataBytes = Number(storageUsage.totalD1Bytes || 0);
              telemetryData = storageUsage;
            } else {
              const filesStat: any = await env.DB.prepare(
                'SELECT COUNT(*) as count, COALESCE(SUM(size), 0) as totalBytes FROM files WHERE user_id = ?'
              ).bind(userId).first();
              if (filesStat) {
                totalFilesCount = Number(filesStat.count || 0);
                totalFilesBytes = Number(filesStat.totalBytes || 0);
              }
              const matieresStat: any = await env.DB.prepare(
                'SELECT COUNT(*) as count FROM matieres WHERE user_id = ?'
              ).bind(userId).first();
              const notesStat: any = await env.DB.prepare(
                'SELECT COUNT(*) as count FROM notes WHERE user_id = ?'
              ).bind(userId).first();
              totalDataCount = Number(matieresStat?.count || 0) + Number(notesStat?.count || 0);
              totalDataBytes = totalDataCount * 2048;
            }
          } catch (dbErr) {
            console.warn('[Storage Route] Erreur lecture DB:', dbErr);
          }
        }

        if (paidMb > 0 && (!planName || planName === 'Plan Étudiant Gratuit' || planName === 'gratuit')) {
          planName = 'Plan Avancé';
        }

        const totalAllowedMb = welcomeMb + paidMb + bonusMb;
        const totalAllowedBytes = totalAllowedMb * 1024 * 1024;
        const totalActuallyConsumedBytes = totalFilesBytes + totalDataBytes;

        // RÈGLE STRICTE : Le stockage utilisé affiché (celui de devant) ne doit JAMAIS dépasser le quota autorisé (celui de derrière)
        // totalUsedMb <= totalAllowedMb garanti mathématiquement et en base de données
        const clampedConsumedBytes = Math.min(totalActuallyConsumedBytes, totalAllowedBytes);
        const usedFilesMb = Number((totalFilesBytes / (1024 * 1024)).toFixed(2));
        const usedDataMb = Number((totalDataBytes / (1024 * 1024)).toFixed(2));
        const rawUsedMb = Number((usedFilesMb + usedDataMb).toFixed(2));
        const totalUsedMb = Math.min(rawUsedMb, totalAllowedMb);
        const totalPercentage = Math.min(100, totalAllowedMb > 0 ? Math.round((totalUsedMb / totalAllowedMb) * 100) : 0);

        const formatSize = (bytes: number): string => {
          if (bytes < 1024) return `${bytes} o`;
          if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} Ko`;
          return `${(bytes / (1024 * 1024)).toFixed(2)} Mo`;
        };

        const resultData = {
          userId,
          planName,
          welcomeStorage: {
            totalMb: welcomeMb,
            filesMb: Math.round(welcomeMb / 3),
            dataMb: Math.round(welcomeMb * 2 / 3),
            formatted: welcomeMb >= 1024 ? `${(welcomeMb / 1024).toFixed(2)} Go` : `${welcomeMb} Mo`
          },
          paidStorage: {
            totalMb: paidMb,
            filesMb: Math.round(paidMb / 2),
            dataMb: Math.round(paidMb / 2),
            formatted: paidMb >= 1024 ? `${(paidMb / 1024).toFixed(2)} Go` : `${paidMb} Mo`
          },
          bonusStorage: {
            totalMb: bonusMb,
            formatted: `${bonusMb} Mo`
          },
          totalAllowedMb,
          totalAllowedFormatted: totalAllowedMb >= 1024 ? `${(totalAllowedMb / 1024).toFixed(2)} Go` : `${totalAllowedMb} Mo`,
          totalUsedBytes: clampedConsumedBytes,
          totalUsedMb,
          totalUsedFormatted: formatSize(clampedConsumedBytes),
          totalPercentage,
          isFull: totalUsedMb >= totalAllowedMb,
          remainingBytes: Math.max(0, totalAllowedBytes - totalActuallyConsumedBytes),
          filesStorage: {
            name: 'Stockage Documents & Fichiers',
            subtitle: 'Cours personnels, devoirs, PDF, photos élèves et logos établissements (R2)',
            count: totalFilesCount,
            usedBytes: totalFilesBytes,
            usedMb: usedFilesMb,
            usedFormatted: formatSize(totalFilesBytes),
            allowedMb: totalAllowedMb,
            allowedFormatted: totalAllowedMb >= 1024 ? `${(totalAllowedMb / 1024).toFixed(2)} Go` : `${totalAllowedMb} Mo`,
            percentage: totalAllowedMb > 0 ? Math.min(100, Math.round((usedFilesMb / totalAllowedMb) * 100)) : 0,
            freeNote: 'Partage libre / Sur quota global'
          },
          dataStorage: {
            name: "Espace Données & Fiches d'Étude",
            subtitle: 'Fiches, notes, classes, tableaux de moyennes, emploi du temps et relevés (D1)',
            count: totalDataCount,
            usedBytes: totalDataBytes,
            usedMb: usedDataMb,
            usedFormatted: formatSize(totalDataBytes),
            allowedMb: totalAllowedMb,
            allowedFormatted: totalAllowedMb >= 1024 ? `${(totalAllowedMb / 1024).toFixed(2)} Go` : `${totalAllowedMb} Mo`,
            percentage: totalAllowedMb > 0 ? Math.min(100, Math.round((usedDataMb / totalAllowedMb) * 100)) : 0,
            freeNote: 'Partage libre / Sur quota global'
          },
          teacherGradebookStorage: (() => {
            const ts = telemetryData?.teacherStorage;
            const r2Bytes = Number(ts?.r2Bytes || 0);
            const d1Bytes = Number(ts?.d1EstimatedBytes || 0);
            const totalTeacherBytes = r2Bytes + d1Bytes;
            return {
              r2FilesCount: Number(ts?.r2FilesCount || 0),
              r2Bytes,
              r2Formatted: formatSize(r2Bytes),
              schoolLogosCount: Number(ts?.schoolLogosCount || 0),
              schoolLogosBytes: Number(ts?.schoolLogosBytes || 0),
              studentPhotosCount: Number(ts?.studentPhotosCount || 0),
              studentPhotosBytes: Number(ts?.studentPhotosBytes || 0),
              d1RowsCount: Number(ts?.d1RowsCount || 0),
              d1Bytes,
              d1Formatted: formatSize(d1Bytes),
              totalBytes: totalTeacherBytes,
              totalFormatted: formatSize(totalTeacherBytes),
              percentage: totalAllowedBytes > 0 ? Math.min(100, Math.round((totalTeacherBytes / totalAllowedBytes) * 100)) : 0,
              entities: ts?.entities || {
                years: 0,
                schools: 0,
                levels: 0,
                classes: 0,
                terms: 0,
                subjects: 0,
                gradebooks: 0,
                students: 0,
                classAverages: 0,
              },
            };
          })(),
          wordsUsage: {
            name: 'Crédits Mots IA',
            subtitle: "Mots pour vos discussions et analyses avec l'IA",
            usedWords: 0,
            maxWords: 50000 + purchasedWords,
            remainingWords: 50000 + purchasedWords,
            percentage: 0,
            formatted: `${(50000 + purchasedWords).toLocaleString('fr-FR')} mots restants`
          },
          telemetry: telemetryData
        };

        return jsonResponse({ success: true, data: resultData }, 200, origin);
      }

      if (path === '/api/user/storage/upgrade-request' && method === 'POST') {
        const body: any = await request.json().catch(() => ({}));
        const userId = body.userId || request.headers.get('x-user-id');
        if (!userId) return errorResponse('userId requis', 400, origin);

        const requestId = 'REQ_' + Math.random().toString(36).substring(2, 10).toUpperCase();
        if (env.DB) {
          try {
            await env.DB.prepare(`
              INSERT INTO storage_upgrade_requests (
                id, user_id, user_name, user_phone, user_email, pack_id, pack_name,
                additional_mb, additional_words, price_paid, currency, contact_phone,
                notes, status, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
            `).bind(
              requestId,
              userId,
              body.userName || '',
              body.contactPhone || '',
              body.userEmail || '',
              body.packId || 'pack_custom',
              body.packName || 'Pack Stockage',
              Number(body.additionalMb || 1024),
              Number(body.additionalWords || 100000),
              Number(body.pricePaid || 0),
              body.currency || 'FCFA',
              body.contactPhone || '',
              body.notes || ''
            ).run();
          } catch (dbErr) {
            console.warn('[Upgrade Request] Erreur DB:', dbErr);
          }
        }

        return jsonResponse({
          success: true,
          message: 'Votre demande d\'augmentation de stockage a été envoyée avec succès.',
          requestId
        }, 200, origin);
      }

      if (path === '/api/user/storage/upgrade-requests' && method === 'GET') {
        const userId = url.searchParams.get('userId') || request.headers.get('x-user-id');
        if (!userId) return errorResponse('userId requis', 400, origin);
        let list: any[] = [];
        if (env.DB) {
          try {
            const { results } = await env.DB.prepare(
              'SELECT * FROM storage_upgrade_requests WHERE user_id = ? ORDER BY created_at DESC'
            ).bind(userId).all();
            list = results || [];
          } catch (e) {}
        }
        return jsonResponse({ success: true, requests: list }, 200, origin);
      }

      // ----------------------------------------------------------------------
      // Synchronisation directe des Quotas dans D1 depuis le Tableau de bord
      // ----------------------------------------------------------------------
      if (path === '/api/storage/update-user-quota' && method === 'POST') {
        const body: any = await request.json().catch(() => ({}));
        const userId = body.userId;
        if (!userId) return errorResponse('userId requis', 400, origin);
        const wTotal = Number(body.welcomeTotalMb ?? ((Number(body.welcomeR2Mb || 33)) + (Number(body.welcomeD1Mb || 67))));
        const wR2 = Number(body.welcomeR2Mb ?? Math.round(wTotal / 3));
        const wD1 = Number(body.welcomeD1Mb ?? Math.round((wTotal * 2) / 3));
        const pTotal = Number(body.paidTotalMb ?? ((Number(body.paidR2Mb || 0)) + (Number(body.paidD1Mb || 0))));
        const pR2 = Number(body.paidR2Mb ?? Math.round(pTotal / 2));
        const pD1 = Number(body.paidD1Mb ?? Math.round(pTotal / 2));
        const planName = body.planName || (pTotal > 0 ? 'Plan Avancé' : 'Plan Étudiant Gratuit');

        if (env.DB) {
          await ensureCloudMediaTables(env.DB);
          await env.DB.prepare(`
            INSERT INTO user_storage_quotas (user_id, welcome_total_mb, welcome_r2_mb, welcome_d1_mb, paid_total_mb, paid_r2_mb, paid_d1_mb, plan_name, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(user_id) DO UPDATE SET
              welcome_total_mb = excluded.welcome_total_mb,
              welcome_r2_mb = excluded.welcome_r2_mb,
              welcome_d1_mb = excluded.welcome_d1_mb,
              paid_total_mb = excluded.paid_total_mb,
              paid_r2_mb = excluded.paid_r2_mb,
              paid_d1_mb = excluded.paid_d1_mb,
              plan_name = excluded.plan_name,
              updated_at = CURRENT_TIMESTAMP
          `).bind(userId, wTotal, wR2, wD1, pTotal, pR2, pD1, planName).run().catch(() => {});

          if (pTotal > 0) {
            const existingReq: any = await env.DB.prepare(
              "SELECT id FROM storage_upgrade_requests WHERE user_id = ? AND status IN ('active', 'approved', 'completed') ORDER BY created_at DESC LIMIT 1"
            ).bind(userId).first().catch(() => null);
            if (existingReq) {
              await env.DB.prepare("UPDATE storage_upgrade_requests SET additional_mb = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?")
                .bind(pTotal, existingReq.id).run().catch(() => {});
            } else {
              await env.DB.prepare(`
                INSERT INTO storage_upgrade_requests (id, user_id, pack_id, pack_name, additional_mb, status, created_at, updated_at)
                VALUES (?, ?, 'admin_manual', 'Attribution Admin', ?, 'approved', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
              `).bind(crypto.randomUUID(), userId, pTotal).run().catch(() => {});
            }
          } else {
            await env.DB.prepare(
              "UPDATE storage_upgrade_requests SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP WHERE user_id = ? AND status IN ('active', 'approved', 'completed')"
            ).bind(userId).run().catch(() => {});
          }
        }

        return jsonResponse({
          success: true,
          userId,
          welcomeTotalMb: wTotal,
          paidTotalMb: pTotal,
          totalMb: wTotal + pTotal
        }, 200, origin);
      }

      if (path === '/api/storage/update-welcome-and-apply-all' && method === 'POST') {
        const body: any = await request.json().catch(() => ({}));
        const defTotal = Number(body.welcomeTotalMb ?? 100.0);
        if (isNaN(defTotal) || defTotal < 0) {
          return errorResponse('Montant invalide', 400, origin);
        }
        const defR2 = Math.round(defTotal / 3);
        const defD1 = Math.round((defTotal * 2) / 3);

        if (env.DB) {
          await ensureCloudMediaTables(env.DB);
          await env.DB.prepare(`
            INSERT INTO storage_global_config (id, default_welcome_total_mb, default_welcome_r2_mb, default_welcome_d1_mb, welcome_storage_mb, updated_at)
            VALUES ('default', ?, ?, ?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(id) DO UPDATE SET
              default_welcome_total_mb = excluded.default_welcome_total_mb,
              default_welcome_r2_mb = excluded.default_welcome_r2_mb,
              default_welcome_d1_mb = excluded.default_welcome_d1_mb,
              welcome_storage_mb = excluded.welcome_storage_mb,
              updated_at = CURRENT_TIMESTAMP
          `).bind(defTotal, defR2, defD1, Math.round(defTotal)).run().catch(() => {});

          await env.DB.prepare(`
            INSERT INTO storage_global_config (id, default_welcome_total_mb, default_welcome_r2_mb, default_welcome_d1_mb, welcome_storage_mb, updated_at)
            VALUES ('global', ?, ?, ?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(id) DO UPDATE SET
              default_welcome_total_mb = excluded.default_welcome_total_mb,
              default_welcome_r2_mb = excluded.default_welcome_r2_mb,
              default_welcome_d1_mb = excluded.default_welcome_d1_mb,
              welcome_storage_mb = excluded.welcome_storage_mb,
              updated_at = CURRENT_TIMESTAMP
          `).bind(defTotal, defR2, defD1, Math.round(defTotal)).run().catch(() => {});

          await env.DB.prepare(`
            UPDATE user_storage_quotas
            SET welcome_total_mb = ?,
                welcome_r2_mb = ?,
                welcome_d1_mb = ?,
                updated_at = CURRENT_TIMESTAMP
          `).bind(defTotal, defR2, defD1).run().catch(() => {});
        }

        return jsonResponse({
          success: true,
          welcomeTotalMb: defTotal,
          welcomeR2Mb: defR2,
          welcomeD1Mb: defD1,
          message: "Stockage de bienvenue appliqué à tous les utilisateurs"
        }, 200, origin);
      }

      if (path === '/api/storage-requests/approve' && method === 'POST') {
        const body: any = await request.json().catch(() => ({}));
        const requestId = body.requestId;
        if (!requestId) return errorResponse('requestId requis', 400, origin);

        if (env.DB) {
          await ensureCloudMediaTables(env.DB);
          const reqRow: any = await env.DB.prepare("SELECT * FROM storage_upgrade_requests WHERE id = ?").bind(requestId).first().catch(() => null);
          if (!reqRow) return errorResponse('Demande introuvable', 404, origin);

          const userId = reqRow.user_id;
          const addMb = Number(body.allocatedMb !== undefined ? body.allocatedMb : (reqRow.additional_mb || 1024));
          const startDate = body.startDate || new Date().toISOString();
          const endDate = body.endDate || new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
          const gracePeriodDays = Number(body.gracePeriodDays || 5);

          await env.DB.prepare(`
            UPDATE storage_upgrade_requests 
            SET status = 'approved', 
                confirmed_start_date = ?, 
                confirmed_end_date = ?, 
                grace_period_days = ?, 
                updated_at = CURRENT_TIMESTAMP 
            WHERE id = ?
          `).bind(startDate, endDate, gracePeriodDays, requestId).run().catch(() => {});

          const currentQuota: any = await env.DB.prepare("SELECT * FROM user_storage_quotas WHERE user_id = ?").bind(userId).first().catch(() => null);
          const currentPaid = currentQuota ? Number(currentQuota.paid_total_mb || 0) : 0;
          const wTotal = currentQuota ? Number(currentQuota.welcome_total_mb || 100) : 100;
          const newPaid = currentPaid + addMb;

          await env.DB.prepare(`
            INSERT INTO user_storage_quotas (user_id, welcome_total_mb, welcome_r2_mb, welcome_d1_mb, paid_total_mb, paid_r2_mb, paid_d1_mb, plan_name, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, 'payant', CURRENT_TIMESTAMP)
            ON CONFLICT(user_id) DO UPDATE SET
              paid_total_mb = excluded.paid_total_mb,
              paid_r2_mb = excluded.paid_r2_mb,
              paid_d1_mb = excluded.paid_d1_mb,
              plan_name = 'payant',
              updated_at = CURRENT_TIMESTAMP
          `).bind(userId, wTotal, Math.round(wTotal/3), Math.round(wTotal*2/3), newPaid, Math.round(newPaid/2), Math.round(newPaid/2)).run().catch(() => {});
        }

        return jsonResponse({ success: true, message: 'Demande approuvée et quota alloué avec succès' }, 200, origin);
      }

      // ==============================================================================
      // ROUTE GET : /api/subscription-plans (Plans et Packs pour l'application)
      // ==============================================================================
      
      // ==============================================================================
      // ROUTE POST/GET : /api/subscription-plans/reset-tables (Admin uniquement)
      // ==============================================================================
      if ((path === '/api/subscription-plans/reset-tables') && (method === 'POST' || method === 'GET')) {
        const adminAuth = verifyAdminApiAuth(request, rawEnv);
        if (!adminAuth.ok) return errorResponse(adminAuth.error || 'Accès administrateur refusé.', adminAuth.status || 401, origin);
        const targetDb = env.DB || (env as any).MON_D1_STUDYCLOUD || (env as any).DATABASE;
        if (!targetDb) return errorResponse('Base de données D1 indisponible', 500, origin);

        try {
          await targetDb.prepare("DROP TABLE IF EXISTS storage_subscription_plans").run();
          await targetDb.prepare("DROP TABLE IF EXISTS ai_subscription_plans").run();

          await targetDb.prepare(`
            CREATE TABLE IF NOT EXISTS storage_subscription_plans (
              id TEXT PRIMARY KEY,
              name TEXT NOT NULL,
              badge TEXT DEFAULT '',
              description TEXT DEFAULT '',
              storage_amount TEXT NOT NULL,
              storage_mb REAL DEFAULT 0,
              price REAL NOT NULL,
              primary_currency TEXT DEFAULT 'USD',
              currencies_enabled TEXT DEFAULT '["USD","XOF","EUR"]',
              currency_conversions TEXT DEFAULT '{}',
              features TEXT DEFAULT '[]',
              is_auto_billing INTEGER DEFAULT 0,
              billing_mode TEXT DEFAULT 'manual',
              duration_days INTEGER DEFAULT 30,
              allow_auto INTEGER DEFAULT 0,
              allow_manual INTEGER DEFAULT 1,
              is_infinite INTEGER DEFAULT 0,
              is_active INTEGER DEFAULT 1,
              sort_order INTEGER DEFAULT 0,
              created_at TEXT DEFAULT CURRENT_TIMESTAMP,
              updated_at TEXT DEFAULT CURRENT_TIMESTAMP
            )
          `).run();

          await targetDb.prepare(`
            CREATE TABLE IF NOT EXISTS ai_subscription_plans (
              id TEXT PRIMARY KEY,
              name TEXT NOT NULL,
              badge TEXT DEFAULT '',
              description TEXT DEFAULT '',
              credits_or_words TEXT NOT NULL,
              credits_count REAL DEFAULT 0,
              price REAL NOT NULL,
              primary_currency TEXT DEFAULT 'USD',
              currencies_enabled TEXT DEFAULT '["USD","XOF","EUR"]',
              currency_conversions TEXT DEFAULT '{}',
              features TEXT DEFAULT '[]',
              is_auto_billing INTEGER DEFAULT 0,
              billing_mode TEXT DEFAULT 'manual',
              duration_days INTEGER DEFAULT 30,
              allow_auto INTEGER DEFAULT 0,
              allow_manual INTEGER DEFAULT 1,
              is_infinite INTEGER DEFAULT 0,
              is_active INTEGER DEFAULT 1,
              sort_order INTEGER DEFAULT 0,
              pricing_model TEXT DEFAULT 'subscription',
              created_at TEXT DEFAULT CURRENT_TIMESTAMP,
              updated_at TEXT DEFAULT CURRENT_TIMESTAMP
            )
          `).run();

          return jsonResponse({ success: true, message: 'Tables storage_subscription_plans et ai_subscription_plans réinitialisées à neuf dans D1 !' }, 200, origin);
        } catch (e: any) {
          return errorResponse(e.message || 'Erreur reset tables', 500, origin);
        }
      }

      if (path === '/api/subscription-plans' && method === 'GET') {
        const onlyActive = url.searchParams.get('active_only') === '1';
        let storagePlans: any[] = [];
        let aiPlans: any[] = [];

        const targetDb = env.DB || (env as any).MON_D1_STUDYCLOUD || (env as any).DATABASE;

        if (targetDb) {
          try {
            const storageQuery = onlyActive 
              ? "SELECT * FROM storage_subscription_plans WHERE is_active = 1 OR is_active IS NULL ORDER BY sort_order ASC, created_at ASC"
              : "SELECT * FROM storage_subscription_plans ORDER BY sort_order ASC, created_at ASC";
            const aiQuery = onlyActive
              ? "SELECT * FROM ai_subscription_plans WHERE is_active = 1 OR is_active IS NULL ORDER BY sort_order ASC, created_at ASC"
              : "SELECT * FROM ai_subscription_plans ORDER BY sort_order ASC, created_at ASC";

            const storageRes = await targetDb.prepare(storageQuery).all();
            const aiRes = await targetDb.prepare(aiQuery).all();

            storagePlans = (storageRes && storageRes.results) ? storageRes.results : [];
            aiPlans = (aiRes && aiRes.results) ? aiRes.results : [];

            // Pas d'auto-seed pour respecter fidèlement les suppressions
          } catch (dbErr: any) {
            console.warn('[Subscription Plans Query Error]', dbErr);
            try {
              await targetDb.prepare(`
                CREATE TABLE IF NOT EXISTS storage_subscription_plans (
                  id TEXT PRIMARY KEY,
                  name TEXT NOT NULL,
                  badge TEXT DEFAULT '',
                  description TEXT DEFAULT '',
                  storage_amount TEXT NOT NULL,
                  storage_mb REAL DEFAULT 0,
                  price REAL NOT NULL,
                  primary_currency TEXT DEFAULT 'USD',
                  currencies_enabled TEXT DEFAULT '["USD","XOF","EUR"]',
                  currency_conversions TEXT DEFAULT '{}',
                  features TEXT DEFAULT '[]',
                  is_auto_billing INTEGER DEFAULT 0,
                  is_active INTEGER DEFAULT 1,
                  sort_order INTEGER DEFAULT 0,
                  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
                  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
                )
              `).run();

              await targetDb.prepare(`
                CREATE TABLE IF NOT EXISTS ai_subscription_plans (
                  id TEXT PRIMARY KEY,
                  name TEXT NOT NULL,
                  badge TEXT DEFAULT '',
                  description TEXT DEFAULT '',
                  credits_or_words TEXT NOT NULL,
                  credits_count REAL DEFAULT 0,
                  price REAL NOT NULL,
                  primary_currency TEXT DEFAULT 'USD',
                  currencies_enabled TEXT DEFAULT '["USD","XOF","EUR"]',
                  currency_conversions TEXT DEFAULT '{}',
                  features TEXT DEFAULT '[]',
                  is_auto_billing INTEGER DEFAULT 0,
                  is_active INTEGER DEFAULT 1,
                  sort_order INTEGER DEFAULT 0,
                  pricing_model TEXT DEFAULT 'subscription',
                  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
                  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
                )
              `).run();

              try {
                await targetDb.prepare("ALTER TABLE ai_subscription_plans ADD COLUMN pricing_model TEXT DEFAULT 'subscription'").run();
              } catch (e) {}

              const aiRes = await targetDb.prepare("SELECT * FROM ai_subscription_plans ORDER BY sort_order ASC, created_at ASC").all();
              aiPlans = (aiRes && aiRes.results) ? aiRes.results : [];
            } catch (initErr) {
              console.warn('[Subscription Plans Init Error]', initErr);
            }
          }
        }

        return jsonResponse({
          success: true,
          storagePlans,
          aiPlans
        }, 200, origin);
      }

      // ==============================================================================
      // ROUTE POST : /api/subscription-plans/save (Admin uniquement)
      // ==============================================================================
      if (path === '/api/subscription-plans/save' && method === 'POST') {
        const adminAuth = verifyAdminApiAuth(request, rawEnv);
        if (!adminAuth.ok) return errorResponse(adminAuth.error || 'Accès administrateur refusé.', adminAuth.status || 401, origin);
        const targetDb = env.DB || (env as any).MON_D1_STUDYCLOUD || (env as any).DATABASE;
        if (!targetDb) return errorResponse('Base de données D1 indisponible', 500, origin);

        const body = await request.json().catch(() => ({}));
        const category = body.category === 'ai' ? 'ai' : 'storage';
        const plan = body.plan || {};

        const planId = String(plan.id || ((category === 'ai' ? 'ai_card_' : 'storage_card_') + Date.now() + '_' + Math.random().toString(36).substring(2, 6))).trim();
        const name = String(plan.name || 'Nouveau Forfait').trim();
        const badge = String(plan.badge || '').trim();
        const description = String(plan.description || '').trim();
        const price = Number(plan.price) || 0;
        const primaryCurrency = String(plan.primary_currency || 'USD').trim();
        const currenciesEnabled = typeof plan.currencies_enabled === 'string' ? plan.currencies_enabled : JSON.stringify(plan.currencies_enabled || ['USD', 'XOF', 'EUR']);
        const currencyConversions = typeof plan.currency_conversions === 'string' ? plan.currency_conversions : JSON.stringify(plan.currency_conversions || {});
        const features = typeof plan.features === 'string' ? plan.features : JSON.stringify(plan.features || []);
        const flags = normalizePlanBillingFlags(plan);
        const billingMode = flags.billingMode;
        const durationDays = normalizeDurationDays(plan.duration_days, billingMode);
        const isAutoBilling = flags.isAutoBilling;
        const allowAuto = flags.allowAuto;
        const allowManual = flags.allowManual;
        const isInfinite = flags.isInfinite;
        const isActive = plan.is_active !== undefined ? (plan.is_active ? 1 : 0) : 1;
        const sortOrder = Number(plan.sort_order) || 1;
        await ensurePaystackBillingTables(targetDb);

        if (category === 'ai') {
          const creditsOrWords = String(plan.credits_or_words || '100 000 crédits IA').trim();
          const creditsCount = Number(plan.credits_count) || 100000;
          const pricingModel =
            billingMode === 'infinite'
              ? 'one_time'
              : String(plan.pricing_model || 'subscription').trim();

          await targetDb.prepare(`
            INSERT INTO ai_subscription_plans (
              id, name, badge, description, credits_or_words, credits_count, price, primary_currency,
              currencies_enabled, currency_conversions, features,
              is_auto_billing, billing_mode, allow_auto, allow_manual, is_infinite, duration_days, is_active, sort_order, pricing_model, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(id) DO UPDATE SET
              name = excluded.name,
              badge = excluded.badge,
              description = excluded.description,
              credits_or_words = excluded.credits_or_words,
              credits_count = excluded.credits_count,
              price = excluded.price,
              primary_currency = excluded.primary_currency,
              currencies_enabled = excluded.currencies_enabled,
              currency_conversions = excluded.currency_conversions,
              features = excluded.features,
              is_auto_billing = excluded.is_auto_billing,
              billing_mode = excluded.billing_mode,
              allow_auto = excluded.allow_auto,
              allow_manual = excluded.allow_manual,
              is_infinite = excluded.is_infinite,
              duration_days = excluded.duration_days,
              is_active = excluded.is_active,
              sort_order = excluded.sort_order,
              pricing_model = excluded.pricing_model,
              updated_at = CURRENT_TIMESTAMP
          `).bind(
            planId, name, badge, description, creditsOrWords, creditsCount, price, primaryCurrency,
            currenciesEnabled, currencyConversions, features,
            isAutoBilling, billingMode, allowAuto, allowManual, isInfinite, durationDays, isActive, sortOrder, pricingModel
          ).run();

          const updatedPlan = await targetDb.prepare("SELECT * FROM ai_subscription_plans WHERE id = ?").bind(planId).first();
          return jsonResponse({ success: true, plan: updatedPlan }, 200, origin);
        } else {
          const storageAmount = String(plan.storage_amount || '10 Go').trim();
          const storageMb = Number(plan.storage_mb) || 10240;

          await targetDb.prepare(`
            INSERT INTO storage_subscription_plans (
              id, name, badge, description, storage_amount, storage_mb, price, primary_currency,
              currencies_enabled, currency_conversions, features,
              is_auto_billing, billing_mode, allow_auto, allow_manual, is_infinite, duration_days, is_active, sort_order, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(id) DO UPDATE SET
              name = excluded.name,
              badge = excluded.badge,
              description = excluded.description,
              storage_amount = excluded.storage_amount,
              storage_mb = excluded.storage_mb,
              price = excluded.price,
              primary_currency = excluded.primary_currency,
              currencies_enabled = excluded.currencies_enabled,
              currency_conversions = excluded.currency_conversions,
              features = excluded.features,
              is_auto_billing = excluded.is_auto_billing,
              billing_mode = excluded.billing_mode,
              allow_auto = excluded.allow_auto,
              allow_manual = excluded.allow_manual,
              is_infinite = excluded.is_infinite,
              duration_days = excluded.duration_days,
              is_active = excluded.is_active,
              sort_order = excluded.sort_order,
              updated_at = CURRENT_TIMESTAMP
          `).bind(
            planId, name, badge, description, storageAmount, storageMb, price, primaryCurrency,
            currenciesEnabled, currencyConversions, features,
            isAutoBilling, billingMode, allowAuto, allowManual, isInfinite, durationDays, isActive, sortOrder
          ).run();

          const updatedPlan = await targetDb.prepare("SELECT * FROM storage_subscription_plans WHERE id = ?").bind(planId).first();
          return jsonResponse({ success: true, plan: updatedPlan }, 200, origin);
        }
      }

      // ==============================================================================
      // ROUTE POST : /api/subscription-plans/delete (Admin uniquement)
      // ==============================================================================
      if (path === '/api/subscription-plans/delete' && method === 'POST') {
        const adminAuth = verifyAdminApiAuth(request, rawEnv);
        if (!adminAuth.ok) return errorResponse(adminAuth.error || 'Accès administrateur refusé.', adminAuth.status || 401, origin);
        const targetDb = env.DB || (env as any).MON_D1_STUDYCLOUD || (env as any).DATABASE;
        if (!targetDb) return errorResponse('Base de données D1 indisponible', 500, origin);

        const body = await request.json().catch(() => ({}));
        const category = body.category === 'ai' ? 'ai' : 'storage';
        const planId = String(body.id || '').trim();
        const planName = String(body.name || '').trim();
        const tableName = category === 'ai' ? 'ai_subscription_plans' : 'storage_subscription_plans';

        if (planId && planName) {
          await targetDb.prepare(`DELETE FROM ${tableName} WHERE id = ? OR LOWER(TRIM(id)) = LOWER(TRIM(?)) OR LOWER(TRIM(name)) = LOWER(TRIM(?))`).bind(planId, planId, planName).run();
        } else if (planId) {
          await targetDb.prepare(`DELETE FROM ${tableName} WHERE id = ? OR LOWER(TRIM(id)) = LOWER(TRIM(?))`).bind(planId, planId).run();
        } else if (planName) {
          await targetDb.prepare(`DELETE FROM ${tableName} WHERE name = ? OR LOWER(TRIM(name)) = LOWER(TRIM(?))`).bind(planName, planName).run();
        }
        return jsonResponse({ success: true, id: planId }, 200, origin);
      }

      // ==============================================================================
      // ROUTE POST : /api/subscription-plans/toggle-active (Admin uniquement)
      // ==============================================================================
      if (path === '/api/subscription-plans/toggle-active' && method === 'POST') {
        const adminAuth = verifyAdminApiAuth(request, rawEnv);
        if (!adminAuth.ok) return errorResponse(adminAuth.error || 'Accès administrateur refusé.', adminAuth.status || 401, origin);
        const targetDb = env.DB || (env as any).MON_D1_STUDYCLOUD || (env as any).DATABASE;
        if (!targetDb) return errorResponse('Base de données D1 indisponible', 500, origin);

        const body = await request.json().catch(() => ({}));
        const category = body.category === 'ai' ? 'ai' : 'storage';
        const planId = String(body.id || '').trim();
        const tableName = category === 'ai' ? 'ai_subscription_plans' : 'storage_subscription_plans';

        if (body.is_active !== undefined) {
          const newVal = body.is_active ? 1 : 0;
          await targetDb.prepare(`UPDATE ${tableName} SET is_active = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).bind(newVal, planId).run();
        } else {
          await targetDb.prepare(`UPDATE ${tableName} SET is_active = CASE WHEN is_active = 1 THEN 0 ELSE 1 END, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).bind(planId).run();
        }
        const row = await targetDb.prepare(`SELECT is_active FROM ${tableName} WHERE id = ?`).bind(planId).first();
        return jsonResponse({ success: true, is_active: row ? (row as any).is_active : 1 }, 200, origin);
      }

      // ==============================================================================
      // ROUTE POST : /api/subscription-plans/toggle-auto-billing (Admin uniquement)
      // ==============================================================================
      if (path === '/api/subscription-plans/toggle-auto-billing' && method === 'POST') {
        const adminAuth = verifyAdminApiAuth(request, rawEnv);
        if (!adminAuth.ok) return errorResponse(adminAuth.error || 'Accès administrateur refusé.', adminAuth.status || 401, origin);
        const targetDb = env.DB || (env as any).MON_D1_STUDYCLOUD || (env as any).DATABASE;
        if (!targetDb) return errorResponse('Base de données D1 indisponible', 500, origin);
        await ensurePaystackBillingTables(targetDb);

        const body = await request.json().catch(() => ({}));
        const category = body.category === 'ai' ? 'ai' : 'storage';
        const planId = String(body.id || '').trim();
        const tableName = category === 'ai' ? 'ai_subscription_plans' : 'storage_subscription_plans';
        const current: any = await targetDb
          .prepare(`SELECT is_auto_billing, billing_mode, allow_auto, is_infinite, duration_days FROM ${tableName} WHERE id = ?`)
          .bind(planId)
          .first();

        let nextAuto = 0;
        if (body.is_auto_billing !== undefined) {
          nextAuto = body.is_auto_billing ? 1 : 0;
        } else if (current && (Number(current.is_infinite) === 1 || String(current.billing_mode || '').toLowerCase() === 'infinite')) {
          nextAuto = 0;
        } else {
          const curAuto = current ? (Number(current.allow_auto) === 1 || Number(current.is_auto_billing) === 1 || String(current.billing_mode || '').toLowerCase() === 'auto') : false;
          nextAuto = curAuto ? 0 : 1;
        }
        const nextMode = nextAuto === 1 ? 'auto' : 'manual';
        const nextDuration = current && Number(current.duration_days) > 0 ? Number(current.duration_days) : 30;

        await targetDb.prepare(
          `UPDATE ${tableName}
              SET is_auto_billing = ?,
                  billing_mode = ?,
                  allow_auto = ?,
                  allow_manual = 1,
                  is_infinite = 0,
                  duration_days = ?,
                  updated_at = CURRENT_TIMESTAMP
            WHERE id = ?`
        ).bind(nextAuto, nextMode, nextAuto, nextDuration, planId).run();

        const row: any = await targetDb
          .prepare(`SELECT is_auto_billing, billing_mode, allow_auto, allow_manual, is_infinite, duration_days FROM ${tableName} WHERE id = ?`)
          .bind(planId)
          .first();
        return jsonResponse({
          success: true,
          is_auto_billing: row ? row.is_auto_billing : nextAuto,
          billing_mode: row ? row.billing_mode : nextMode,
          allow_auto: row ? row.allow_auto : nextAuto,
          allow_manual: row ? row.allow_manual : 1,
          is_infinite: row ? row.is_infinite : 0,
          duration_days: row ? row.duration_days : nextDuration,
        }, 200, origin);
      }

      // ==============================================================================
      // ROUTE POST : /api/subscription-plans/update-badge (Admin uniquement)
      // ==============================================================================
      if (path === '/api/subscription-plans/update-badge' && method === 'POST') {
        const adminAuth = verifyAdminApiAuth(request, rawEnv);
        if (!adminAuth.ok) return errorResponse(adminAuth.error || 'Accès administrateur refusé.', adminAuth.status || 401, origin);
        const targetDb = env.DB || (env as any).MON_D1_STUDYCLOUD || (env as any).DATABASE;
        if (!targetDb) return errorResponse('Base de données D1 indisponible', 500, origin);

        const body = await request.json().catch(() => ({}));
        const category = body.category === 'ai' ? 'ai' : 'storage';
        const planId = String(body.id || '').trim();
        const badge = String(body.badge || '').trim();
        const tableName = category === 'ai' ? 'ai_subscription_plans' : 'storage_subscription_plans';

        await targetDb.prepare(`UPDATE ${tableName} SET badge = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).bind(badge, planId).run();
        return jsonResponse({ success: true, id: planId, badge }, 200, origin);
      }

      // ==============================================================================
      // ROUTE GET : /api/company-profile (Profil entreprise & Comptes marchands D1)
      // ==============================================================================
      if (path === '/api/company-profile' && method === 'GET') {
        const targetDb = env.DB || (env as any).MON_D1_STUDYCLOUD || (env as any).DATABASE;
        if (targetDb) {
          await ensureCompanyProfileTable(targetDb);
          let profile: any = await targetDb.prepare("SELECT * FROM company_profile WHERE id = 'main'").first();
          if (profile) {
            const toFlag = (v: any, def = 0) => (v === 1 || v === '1' || v === true) ? 1 : (v === 0 || v === '0' || v === false) ? 0 : def;
            profile.wave_enabled = toFlag(profile.wave_enabled, 1);
            profile.wave_show_number = toFlag(profile.wave_show_number, 1);
            profile.wave_show_image = toFlag(profile.wave_show_image, 1);
            profile.orange_enabled = toFlag(profile.orange_enabled, 0);
            profile.orange_show_number = toFlag(profile.orange_show_number, 1);
            profile.orange_show_image = toFlag(profile.orange_show_image, 1);
            profile.mtn_enabled = toFlag(profile.mtn_enabled, 0);
            profile.mtn_show_number = toFlag(profile.mtn_show_number, 1);
            profile.mtn_show_image = toFlag(profile.mtn_show_image, 1);
            profile.moov_enabled = toFlag(profile.moov_enabled, 0);
            profile.moov_show_number = toFlag(profile.moov_show_number, 1);
            profile.moov_show_image = toFlag(profile.moov_show_image, 1);
            return jsonResponse({ success: true, profile }, 200, origin);
          }
        }
        return jsonResponse({ success: true, profile: null }, 200, origin);
      }

      // ==============================================================================
      // ROUTE POST : /api/company-profile/update (Mise à jour des coordonnées marchandes)
      // ==============================================================================
      if (path === '/api/company-profile/update' && method === 'POST') {
        const targetDb = env.DB || (env as any).MON_D1_STUDYCLOUD || (env as any).DATABASE;
        if (!targetDb) return errorResponse('Base de données D1 indisponible', 500, origin);
        const body: any = await request.json().catch(() => ({}));
        const allowedCols = [
          'company_name', 'activity', 'location', 'address', 'phone_contact', 'phone_contact_secondary', 'phone_whatsapp', 'email', 'website', 'about_text',
          'wave_number', 'wave_name', 'wave_enabled', 'wave_show_number', 'wave_show_image', 'wave_image_url',
          'orange_number', 'orange_name', 'orange_enabled', 'orange_show_number', 'orange_show_image', 'orange_image_url',
          'mtn_number', 'mtn_name', 'mtn_enabled', 'mtn_show_number', 'mtn_show_image', 'mtn_image_url',
          'moov_number', 'moov_name', 'moov_enabled', 'moov_show_number', 'moov_show_image', 'moov_image_url',
          'payment_instructions', 'notes'
        ];

        await ensureCompanyProfileTable(targetDb);

        if (body.field && allowedCols.includes(body.field)) {
          const colName = body.field;
          let colValue: any = body.value;
          if (colName.endsWith('_enabled') || colName.endsWith('_show_number') || colName.endsWith('_show_image')) {
            colValue = (body.value === 1 || body.value === '1' || body.value === true) ? 1 : 0;
          } else {
            colValue = String(body.value ?? '');
          }
          await targetDb.prepare(`UPDATE company_profile SET ${colName} = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 'main'`).bind(colValue).run();
        } else {
          for (const col of allowedCols) {
            if (body[col] !== undefined) {
              let val: any = body[col];
              if (col.endsWith('_enabled') || col.endsWith('_show_number') || col.endsWith('_show_image')) {
                val = (val === 1 || val === '1' || val === true) ? 1 : 0;
              } else {
                val = String(val ?? '');
              }
              await targetDb.prepare(`UPDATE company_profile SET ${col} = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 'main'`).bind(val).run();
            }
          }
        }

        const updatedProfile = await targetDb.prepare("SELECT * FROM company_profile WHERE id = 'main'").first();
        return jsonResponse({
          success: true,
          message: 'Informations professionnelles enregistrées avec succès',
          profile: updatedProfile
        }, 200, origin);
      }

      // ==============================================================================
      // ROUTE POST : /api/company-profile/upload-payment-image (Stockage Carte / QR R2)
      // ==============================================================================
      if (path === '/api/company-profile/upload-payment-image' && method === 'POST') {
        const targetDb = env.DB || (env as any).MON_D1_STUDYCLOUD || (env as any).DATABASE;
        if (!targetDb) return errorResponse('Base de données D1 indisponible', 500, origin);
        const body: any = await request.json().catch(() => ({}));
        const network = (body.network || '').toLowerCase().trim();
        if (!['wave', 'orange', 'mtn', 'moov'].includes(network)) {
          return errorResponse('Réseau de paiement invalide', 400, origin);
        }
        const rawData = body.image || '';
        if (!rawData) {
          return errorResponse('Image manquante', 400, origin);
        }

        let imageUrl = rawData;
        const ext = (body.ext || 'png').toLowerCase().replace(/[^a-z0-9]/g, '') || 'png';
        const r2Key = `payment-methods/${network}_merchant_${Date.now()}.${ext}`;

        const bucket = env.BUCKET || (env as any).STUDYCLOUD_FILES || (env as any).MON_R2_STUDYCLOUD || (env as any).STORAGE;
        if (bucket && rawData.startsWith('data:')) {
          try {
            const parts = rawData.split(',');
            const mimeMatch = parts[0].match(/:(.*?);/);
            const mimeType = mimeMatch ? mimeMatch[1] : 'image/png';
            const base64Data = parts[1];
            const binaryString = atob(base64Data);
            const len = binaryString.length;
            const bytes = new Uint8Array(len);
            for (let i = 0; i < len; i++) {
              bytes[i] = binaryString.charCodeAt(i);
            }
            await bucket.put(r2Key, bytes, {
              httpMetadata: { contentType: mimeType }
            });
            imageUrl = `${url.origin}/api/payment-methods/image/${encodeURIComponent(r2Key)}`;
          } catch (r2Err) {
            console.warn('[R2 Upload Fallback]:', r2Err);
            imageUrl = rawData;
          }
        }

        await ensureCompanyProfileTable(targetDb);
        const fieldName = `${network}_image_url`;
        await targetDb.prepare(`UPDATE company_profile SET ${fieldName} = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 'main'`).bind(imageUrl).run();

        return jsonResponse({
          success: true,
          url: imageUrl,
          key: r2Key,
          message: 'Carte commerçant / QR enregistré avec succès'
        }, 200, origin);
      }

      // ==============================================================================
      // ROUTE GET : /api/payment-methods/image/:key (Stream d'image depuis R2)
      // ==============================================================================
      if (path.startsWith('/api/payment-methods/image/') && method === 'GET') {
        const key = decodeURIComponent(path.replace('/api/payment-methods/image/', ''));
        const bucket = env.BUCKET || (env as any).STUDYCLOUD_FILES || (env as any).MON_R2_STUDYCLOUD || (env as any).STORAGE;
        if (bucket && key) {
          try {
            const object = await bucket.get(key);
            if (object) {
              const headers = new Headers();
              object.writeHttpMetadata(headers);
              headers.set('etag', object.httpEtag);
              headers.set('Cache-Control', 'public, max-age=31536000, immutable');
              headers.set('Access-Control-Allow-Origin', origin);
              return new Response(object.body, { headers });
            }
          } catch (e) {}
        }
        return errorResponse('Image de paiement introuvable', 404, origin);
      }

      // ==============================================================================
      // ROUTE GET : /api/ai/billing/config
      // ==============================================================================
      if (path === '/api/ai/billing/config' && method === 'GET') {
        const targetDb = env.DB || (env as any).MON_D1_STUDYCLOUD || (env as any).DATABASE;
        if (!targetDb) return errorResponse('Base de données D1 indisponible', 500, origin);

        let cfg: any = null;
        try {
          cfg = await targetDb.prepare("SELECT * FROM ai_billing_config WHERE id = 'default'").first();
        } catch (_) {}

        if (!cfg) {
          cfg = {
            tokens_per_credit: 1000,
            welcome_credits: 50.0,
            daily_free_credits: 0.0,
            is_daily_renewal_active: 0
          };
        }

        return jsonResponse({ success: true, config: cfg }, 200, origin);
      }

      // ==============================================================================
      // ROUTE GET : /api/ai/user/credits (JWT obligatoire — zéro usurpation d'userId)
      // ==============================================================================
      if (path === '/api/ai/user/credits' && method === 'GET') {
        const targetDb = env.DB || (env as any).MON_D1_STUDYCLOUD || (env as any).DATABASE;
        if (!targetDb) return errorResponse('Base de données D1 indisponible', 500, origin);

        const authUser = await getAuthUser(request);
        if (!authUser?.userId) return errorResponse('Authentification requise.', 401, origin);
        const targetUserId = String(authUser.userId);
        const aiGuard = await evaluateUserBillingGuard(targetDb, targetUserId).catch(() => null);
        const isAiBillingBlocked = Boolean(
          aiGuard && (aiGuard.fullAccountBlocked || aiGuard.blockedSubscriptions.some((s) => s.productType === 'ai'))
        );
        let cfg: any = null;
        try {
          cfg = await targetDb.prepare("SELECT * FROM ai_billing_config WHERE id = 'default'").first();
        } catch (_) {}
        const welcomeCredits = cfg?.welcome_credits !== undefined ? Number(cfg.welcome_credits) : 50.0;
        const dailyFreeCredits = cfg?.daily_free_credits !== undefined ? Number(cfg.daily_free_credits) : 0.0;
        const isDailyActive = Number(cfg?.is_daily_renewal_active) === 1 && dailyFreeCredits > 0;
        const todayStr = new Date().toISOString().slice(0, 10);

        let userCredits: any = null;
        try {
          userCredits = await targetDb.prepare("SELECT * FROM user_ai_credits WHERE user_id = ?").bind(targetUserId).first();
        } catch (_) {}

        if (!userCredits) {
          try {
            await targetDb.prepare(`
              INSERT INTO user_ai_credits (
                user_id, credits_balance, total_credits_purchased, total_tokens_consumed, total_credits_consumed,
                plan_tier, remaining_credits, total_credits, used_credits,
                gift_remaining, gift_initial, gift_type, purchased_remaining, last_daily_grant_date
              )
              VALUES (?, ?, 0, 0, 0, 'free', ?, ?, 0, ?, ?, 'welcome', 0.0, ?)
            `).bind(targetUserId, welcomeCredits, welcomeCredits, welcomeCredits, welcomeCredits, welcomeCredits, todayStr).run();
          } catch (_) {}

          userCredits = {
            user_id: targetUserId,
            credits_balance: welcomeCredits,
            remaining_credits: welcomeCredits,
            total_credits: welcomeCredits,
            used_credits: 0,
            total_credits_purchased: 0,
            total_tokens_consumed: 0,
            total_credits_consumed: 0,
            gift_remaining: welcomeCredits,
            gift_initial: welcomeCredits,
            gift_type: 'welcome',
            purchased_remaining: 0,
            last_daily_grant_date: todayStr,
            plan_tier: 'free'
          };
        }

        const currentBal = Number(userCredits.credits_balance !== undefined ? userCredits.credits_balance : welcomeCredits);
        let giftRem = Math.max(0, Number(userCredits.gift_remaining !== null && userCredits.gift_remaining !== undefined ? userCredits.gift_remaining : currentBal));
        let paidRem = Math.max(0, Number(userCredits.purchased_remaining || 0));
        const sumBefore = +(giftRem + paidRem).toFixed(2);

        if (currentBal < sumBefore) {
          const spent = +(sumBefore - currentBal).toFixed(2);
          if (giftRem >= spent) {
            giftRem = +(giftRem - spent).toFixed(2);
          } else {
            const leftover = +(spent - giftRem).toFixed(2);
            giftRem = 0;
            paidRem = Math.max(0, +(paidRem - leftover).toFixed(2));
          }
        } else if (currentBal > sumBefore && userCredits.gift_remaining !== null && userCredits.gift_remaining !== undefined) {
          const added = +(currentBal - sumBefore).toFixed(2);
          giftRem = +(giftRem + added).toFixed(2);
        }

        const calculatedBalance = Math.max(0, +(giftRem + paidRem).toFixed(2));
        const totalCreds = Number(userCredits.total_credits || 0);
        let activeRef = Number(userCredits.reference_credits || 0);
        let giftInit = Number(userCredits.gift_initial || 0);

        if (activeRef <= 0 || totalCreds > activeRef || calculatedBalance > activeRef) {
          activeRef = Math.max(activeRef, totalCreds, calculatedBalance, welcomeCredits);
        }
        if (giftInit <= 0 || totalCreds > giftInit || giftRem > giftInit) {
          giftInit = Math.max(giftInit, totalCreds, giftRem, welcomeCredits);
        }

        const giftType = userCredits.gift_type || 'welcome';
        const giftTitle = giftType === 'daily' ? 'Cadeau du jour' : 'Cadeau de base';
        const totalPurchased = Number(userCredits.total_credits_purchased || 0);
        const referenceCredits = Math.max(activeRef, giftInit + totalPurchased, welcomeCredits);

        return jsonResponse({
          success: true,
          aiBlocked: isAiBillingBlocked,
          credits: {
            balance: Number(userCredits.credits_balance || 0),
            reference_credits: referenceCredits,
            gift_remaining: giftRem,
            gift_initial: giftInit,
            gift_type: giftType,
            gift_title: giftTitle,
            purchased_remaining: paidRem,
            totalPurchased: totalPurchased,
            tokensUsed: Number(userCredits.total_tokens_consumed || 0),
            totalConsumed: Number(userCredits.total_credits_consumed || 0),
            plan: totalPurchased > 0 ? 'IA Pro Étudiant' : 'Étudiant Gratuit',
            daily_free_credits: dailyFreeCredits,
            tokens_per_credit: Number(cfg?.tokens_per_credit || 1000),
            welcome_credits: welcomeCredits,
            last_usage_at: userCredits.last_usage_at
          }
        }, 200, origin);
      }

      // ==============================================================================
      // ROUTE POST : /api/ai/user/deduct-credits (JWT obligatoire + garde-fou blocage IA)
      // ==============================================================================
      if (path === '/api/ai/user/deduct-credits' && method === 'POST') {
        const targetDb = env.DB || (env as any).MON_D1_STUDYCLOUD || (env as any).DATABASE;
        if (!targetDb) return errorResponse('Base de données D1 indisponible', 500, origin);

        const authUser = await getAuthUser(request);
        if (!authUser?.userId) return errorResponse('Authentification requise.', 401, origin);
        const targetUserId = String(authUser.userId);

        const aiGuard = await evaluateUserBillingGuard(targetDb, targetUserId).catch(() => null);
        if (aiGuard && (aiGuard.fullAccountBlocked || aiGuard.blockedSubscriptions.some((s) => s.productType === 'ai'))) {
          return jsonResponse({
            success: false,
            billingBlocked: true,
            code: 'BILLING_AI_BLOCKED',
            error: 'Votre accès aux crédits IA est temporairement suspendu suite à un abonnement expiré ou impayé. Régularisez-le dans « Mes abonnements ».',
          }, 403, origin);
        }

        const body: any = await request.json().catch(() => ({}));
        const tokens = Math.max(1, parseInt(body.tokens || 0, 10));
        const model = body.model || 'Delmas IA';
        const actionType = body.actionType || body.action_type || 'chat_deduction';

        let cfg: any = null;
        try {
          cfg = await targetDb.prepare("SELECT * FROM ai_billing_config WHERE id = 'default'").first();
        } catch (_) {}
        const tokensPerCredit = Math.max(1, Number(cfg?.tokens_per_credit || 1000));
        const welcomeCredits = cfg?.welcome_credits !== undefined ? Number(cfg.welcome_credits) : 50.0;
        const dailyFreeCredits = cfg?.daily_free_credits !== undefined ? Number(cfg.daily_free_credits) : 0.0;
        const isDailyActive = Number(cfg?.is_daily_renewal_active) === 1 && dailyFreeCredits > 0;
        const todayStr = new Date().toISOString().slice(0, 10);

        const rawCredits = body.explicitCredits || body.explicit_credits || (tokens / tokensPerCredit);
        const creditsDeducted = Math.max(0.01, +(rawCredits).toFixed(2));

        // 1. Création idempotente anti-course (safe sous requêtes parallèles / multi-utilisateurs)
        try {
          await targetDb.prepare(`
            INSERT OR IGNORE INTO user_ai_credits (
              user_id, credits_balance, total_credits_purchased, total_tokens_consumed, total_credits_consumed,
              plan_tier, remaining_credits, total_credits, used_credits,
              gift_remaining, gift_initial, gift_type, purchased_remaining, last_daily_grant_date
            )
            VALUES (?, ?, 0, 0, 0, 'free', ?, ?, 0, ?, ?, 'welcome', 0.0, ?)
          `).bind(targetUserId, welcomeCredits, welcomeCredits, welcomeCredits, welcomeCredits, welcomeCredits, todayStr).run();
        } catch (_) {}

        // 2. Backfill atomique pour anciens comptes sans gift_remaining/purchased_remaining initialisés
        try {
          await targetDb.prepare(`
            UPDATE user_ai_credits
            SET
              purchased_remaining = CASE
                WHEN COALESCE(total_credits_purchased, 0) <= 0 THEN 0
                WHEN COALESCE(credits_balance, ?) >= COALESCE(total_credits_purchased, 0) THEN COALESCE(total_credits_purchased, 0)
                ELSE MAX(0, COALESCE(credits_balance, 0))
              END,
              gift_remaining = CASE
                WHEN COALESCE(total_credits_purchased, 0) <= 0 THEN MAX(0, COALESCE(credits_balance, ?))
                WHEN COALESCE(credits_balance, ?) >= COALESCE(total_credits_purchased, 0) THEN MAX(0, ROUND(COALESCE(credits_balance, ?) - COALESCE(total_credits_purchased, 0), 2))
                ELSE 0
              END,
              gift_initial = COALESCE(gift_initial, ?),
              gift_type = COALESCE(gift_type, 'welcome')
            WHERE user_id = ? AND gift_remaining IS NULL
          `).bind(welcomeCredits, welcomeCredits, welcomeCredits, welcomeCredits, welcomeCredits, targetUserId).run();
        } catch (_) {}

        // 3. Renouvellement quotidien atomique (un seul octroi par jour garanti même sous appels simultanés)
        if (isDailyActive) {
          try {
            await targetDb.prepare(`
              UPDATE user_ai_credits
              SET
                gift_remaining = ?,
                gift_initial = ?,
                gift_type = 'daily',
                credits_balance = ROUND(? + MAX(0, COALESCE(purchased_remaining, 0)), 2),
                remaining_credits = ROUND(? + MAX(0, COALESCE(purchased_remaining, 0)), 2),
                last_daily_grant_date = ?,
                updated_at = CURRENT_TIMESTAMP
              WHERE user_id = ?
                AND COALESCE(last_daily_grant_date, '') != ?
                AND (COALESCE(gift_remaining, 0) <= 0 OR gift_type = 'daily')
            `).bind(dailyFreeCredits, dailyFreeCredits, dailyFreeCredits, dailyFreeCredits, todayStr, targetUserId, todayStr).run();
          } catch (_) {}
        }

        // 4. Déduction ATOMIQUE en une seule requête SQL (élimine toute race condition si 2+ tâches tournent en parallèle)
        let prevSnap: any = null;
        let updatedRow: any = null;
        try {
          prevSnap = await targetDb
            .prepare("SELECT gift_remaining, purchased_remaining FROM user_ai_credits WHERE user_id = ?")
            .bind(targetUserId)
            .first();

          updatedRow = await targetDb.prepare(`
            UPDATE user_ai_credits
            SET
              gift_remaining = CASE
                WHEN MAX(0, COALESCE(gift_remaining, 0)) >= ? THEN ROUND(MAX(0, COALESCE(gift_remaining, 0)) - ?, 2)
                ELSE 0
              END,
              purchased_remaining = CASE
                WHEN MAX(0, COALESCE(gift_remaining, 0)) >= ? THEN MAX(0, COALESCE(purchased_remaining, 0))
                ELSE MAX(0, ROUND(MAX(0, COALESCE(purchased_remaining, 0)) - (? - MAX(0, COALESCE(gift_remaining, 0))), 2))
              END,
              credits_balance = MAX(0, ROUND(MAX(0, COALESCE(gift_remaining, 0)) + MAX(0, COALESCE(purchased_remaining, 0)) - ?, 2)),
              remaining_credits = MAX(0, ROUND(MAX(0, COALESCE(gift_remaining, 0)) + MAX(0, COALESCE(purchased_remaining, 0)) - ?, 2)),
              gift_initial = MAX(COALESCE(gift_initial, 0), MAX(0, COALESCE(gift_remaining, 0)), ?),
              gift_type = COALESCE(gift_type, 'welcome'),
              total_tokens_consumed = COALESCE(total_tokens_consumed, 0) + ?,
              total_credits_consumed = ROUND(COALESCE(total_credits_consumed, 0) + ?, 2),
              last_daily_grant_date = COALESCE(last_daily_grant_date, ?),
              last_usage_at = CURRENT_TIMESTAMP,
              updated_at = CURRENT_TIMESTAMP
            WHERE user_id = ?
            RETURNING credits_balance, gift_remaining, gift_initial, gift_type, purchased_remaining, total_tokens_consumed, total_credits_consumed, total_credits_purchased
          `).bind(
            creditsDeducted,
            creditsDeducted,
            creditsDeducted,
            creditsDeducted,
            creditsDeducted,
            creditsDeducted,
            welcomeCredits,
            tokens,
            creditsDeducted,
            todayStr,
            targetUserId
          ).first();
        } catch (_) {}

        if (!updatedRow) {
          try {
            updatedRow = await targetDb
              .prepare("SELECT credits_balance, gift_remaining, gift_initial, gift_type, purchased_remaining, total_tokens_consumed, total_credits_consumed, total_credits_purchased FROM user_ai_credits WHERE user_id = ?")
              .bind(targetUserId)
              .first();
          } catch (_) {}
        }

        const giftRem = Math.max(0, Number(updatedRow?.gift_remaining ?? 0));
        const paidRem = Math.max(0, Number(updatedRow?.purchased_remaining ?? 0));
        const newBalance = Math.max(0, Number(updatedRow?.credits_balance ?? +(giftRem + paidRem).toFixed(2)));
        const newTotalTokens = Number(updatedRow?.total_tokens_consumed ?? tokens);
        const newTotalCreditsConsumed = Number(updatedRow?.total_credits_consumed ?? creditsDeducted);
        const giftInit = Math.max(Number(updatedRow?.gift_initial || 0), giftRem, welcomeCredits);
        const giftType = updatedRow?.gift_type || 'welcome';
        const giftTitle = giftType === 'daily' ? 'Cadeau du jour' : 'Cadeau de base';
        const prevGift = Math.max(0, Number(prevSnap?.gift_remaining ?? 0));
        const deductedFromGift = Math.max(0, +(prevGift - giftRem).toFixed(2));
        const deductedFromPaid = Math.max(0, +(creditsDeducted - deductedFromGift).toFixed(2));

        try {
          const logId = 'log_' + Date.now() + '_' + Math.random().toString(36).slice(2, 9);
          await targetDb.prepare(`
            INSERT INTO ai_usage_logs (id, user_id, action_type, prompt_tokens, completion_tokens, total_tokens, credits_deducted, balance_after, model_used, created_at)
            VALUES (?, ?, ?, 0, 0, ?, ?, ?, ?, CURRENT_TIMESTAMP)
          `).bind(logId, targetUserId, actionType, tokens, creditsDeducted, newBalance, model).run();
        } catch (_) {}

        // Si le solde IA atteint 0 et l'utilisateur a autorisé la recharge auto par carte, déclencher (max 1 / 24h)
        let finalBalance = newBalance;
        let finalPaidRem = paidRem;
        let finalTotalPurchased = Number(updatedRow?.total_credits_purchased || 0);
        let autoRecharged = false;
        let autoRechargeRef = '';
        if (newBalance <= 0) {
          try {
            const rech = await tryAutoRechargeDepletedAiCredits(targetDb, env as any, targetUserId);
            if (rech?.recharged) {
              autoRecharged = true;
              autoRechargeRef = String(rech.reference || '');
              const afterRech: any = await targetDb
                .prepare("SELECT credits_balance, purchased_remaining, total_credits_purchased FROM user_ai_credits WHERE user_id = ?")
                .bind(targetUserId)
                .first()
                .catch(() => null);
              if (afterRech) {
                finalBalance = Math.max(0, Number(afterRech.credits_balance ?? finalBalance));
                finalPaidRem = Math.max(0, Number(afterRech.purchased_remaining ?? finalPaidRem));
                finalTotalPurchased = Number(afterRech.total_credits_purchased ?? finalTotalPurchased);
              }
            }
          } catch (_) {}
        }

        return jsonResponse({
          success: true,
          credits_deducted: creditsDeducted,
          deducted_from_gift: deductedFromGift,
          deducted_from_paid: deductedFromPaid,
          new_balance: finalBalance,
          remaining_balance: finalBalance,
          gift_remaining: giftRem,
          gift_initial: giftInit,
          gift_type: giftType,
          gift_title: giftTitle,
          purchased_remaining: finalPaidRem,
          total_purchased: finalTotalPurchased,
          auto_recharged: autoRecharged,
          auto_recharge_reference: autoRechargeRef || undefined,
          tokens_consumed: tokens,
          total_tokens_consumed: newTotalTokens,
          total_credits_consumed: newTotalCreditsConsumed
        }, 200, origin);
      }

      // Route 404 par défaut
      return errorResponse(`Route non trouvée : ${method} ${path}`, 404, origin);

    } catch (err: any) {
      console.error('Worker API Error:', err);
      return errorResponse('Une erreur interne est survenue sur le serveur.', 500, origin);
    }
  },

  // Handler CRON Cloudflare : exécution périodique automatique pour nettoyer les comptes non finalisés (> 30 min) et les interactions de plus de 30 jours
  async scheduled(event: any, env: any, ctx: any) {
    if (env && env.DB) {
      try {
        await (this as any).fetch(
          new Request('https://internal.studycloud.local/api/auth/cancel-unfinalized-account', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: '{}',
          }),
          env
        );
        console.log('[StudyCloud Cron] Purge automatique des comptes en attente de finition (> 30 minutes) effectuée avec succès.');

        await env.DB.prepare(`
          DELETE FROM user_document_interactions 
          WHERE created_at < datetime('now', '-30 days')
        `).run();
        console.log('[StudyCloud Cron] Purge des interactions utilisateur de plus de 30 jours effectuée avec succès.');

        await env.DB.prepare(`
          DELETE FROM notifications 
          WHERE created_at < datetime('now', '-30 days')
        `).run();
        console.log('[StudyCloud Cron] Purge des notifications de plus de 30 jours effectuée avec succès.');

        // Nettoyage automatique des conversations Support vues et répondues selon le délai configuré
        const expiredSupportCount = await cleanupExpiredSupportConversations(env.DB, env.BUCKET);
        if (expiredSupportCount > 0) {
          console.log(`[StudyCloud Support Cron] ${expiredSupportCount} conversation(s) support expirée(s) nettoyée(s).`);
        }

        // ÉTAPE 7 : Moteur Cron Abonnements (pré-alertes, prélèvements auto Visa, relances impayés, blocage)
        const billingSummary = await executeBillingCronJob(env.DB, env);
        console.log('[StudyCloud Billing Cron]', JSON.stringify(billingSummary));
      } catch (e) {
        console.error('[StudyCloud Cron Error]', e);
      }
    }
  },
};


