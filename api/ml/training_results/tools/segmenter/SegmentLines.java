import java.io.*;
import java.nio.charset.StandardCharsets;
import vn.pipeline.Annotation;
import vn.pipeline.VnCoreNLP;
import vn.pipeline.Word;

/**
 * Word-segments a UTF-8 file line by line with VnCoreNLP RDRSegmenter ("wseg" annotator only).
 * One review per input line -> one space-joined segmented review per output line (multi-syllable words joined by "_").
 * Must be run with the VnCoreNLP folder as working directory (models/wordsegmenter is resolved from there).
 */
public class SegmentLines {
    public static void main(String[] args) throws Exception {
        VnCoreNLP pipeline = new VnCoreNLP(new String[]{"wseg"});
        try (BufferedReader in = new BufferedReader(new InputStreamReader(new FileInputStream(args[0]), StandardCharsets.UTF_8));
             PrintWriter out = new PrintWriter(new OutputStreamWriter(new FileOutputStream(args[1]), StandardCharsets.UTF_8))) {
            String line;
            while ((line = in.readLine()) != null) {
                if (line.trim().isEmpty()) {
                    out.print("\n");
                    continue;
                }
                Annotation ann = new Annotation(line);
                pipeline.annotate(ann);
                StringBuilder sb = new StringBuilder();
                for (Word w : ann.getWords()) {
                    if (sb.length() > 0) sb.append(' ');
                    sb.append(w.getForm());
                }
                out.print(sb.toString());
                out.print("\n");
            }
        }
    }
}
