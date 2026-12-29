import { requireOptionalNativeModule } from 'expo';

type PdfPageModule = {
  firstPage(uri: string): Promise<{ locked: true } | { locked: false; uri: string; pages: number }>;
};

export default requireOptionalNativeModule<PdfPageModule>('PdfPage');
