import Foundation

/// Printed text on an item → its make and model, by Firebase's on-device model (text only; the photo never goes in).
/// Apple Vision reads the text on the owner's crop first (LabelReader); this keeps only the brand and model words,
/// so stray words on a label ("WARNING", serial numbers, care text) don't go to the cloud with the crop.
/// Pure: the prompt and the rule that keeps only words really in the text. The call itself is Cloud.labelFields.
enum PrintedLabel {
    /// The same field rules as the web's LABEL_PROMPT: exactly as written, "" when none, no guessing.
    static func prompt(_ text: String) -> String {
        """
        Text was read from a photo of one household item. Copy the brand name into make, and the model name or model number into model, exactly as written in the text. Use "" for any you cannot find. Do not guess or add anything that is not in the text.

        Text: "\(text)"
        """
    }

    /// A field is kept only if it appears in the text the recogniser read (ignoring case and spacing): a small model can't add a brand.
    static func keep(_ field: String, in text: String) -> String {
        let f = field.trimmingCharacters(in: .whitespacesAndNewlines.union(CharacterSet(charactersIn: "\"'“”‘’")))
        func squash(_ s: String) -> String { s.lowercased().filter { $0.isLetter || $0.isNumber } }
        guard f.filter({ $0.isLetter || $0.isNumber }).count >= 2, squash(text).contains(squash(f)) else { return "" }
        return String(f.prefix(60))
    }

    /// "make model", without repeating a make the model already starts with; "" when neither was found.
    static func printed(make: String, model: String, from text: String) -> String {
        let mk = keep(make, in: text), md = keep(model, in: text)
        if !mk.isEmpty, md.lowercased().hasPrefix(mk.lowercased()) { return md }
        return [mk, md].filter { !$0.isEmpty }.joined(separator: " ")
    }
}
