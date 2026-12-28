import unittest
from unittest.mock import patch

from chatbot import (
    InvalidResearchCitationsError,
    generate_general_research_answer,
    generate_research_answer,
)


class ResearchAnswerTests(unittest.TestCase):
    @patch("chatbot._ai_settings", return_value=("ollama", "", "", "model"))
    @patch("chatbot._call_ai", return_value="The answer is supported [D2].")
    def test_source_answer_rejects_unknown_citation(self, _call_ai, _ai_settings):
        with self.assertRaises(InvalidResearchCitationsError):
            generate_research_answer(
                "Question?",
                "Australia",
                [{"id": "D1", "passage": "Evidence."}],
            )

    @patch("chatbot._ai_settings", return_value=("ollama", "", "", "model"))
    @patch("chatbot._call_ai", return_value="General guidance without citations.")
    def test_general_answer_does_not_require_citations(
        self,
        call_ai,
        _ai_settings,
    ):
        answer = generate_general_research_answer(
            "Question?",
            "Australia",
        )

        self.assertEqual(answer, "General guidance without citations.")
        system_prompt = call_ai.call_args.args[0][0]["content"]
        user_prompt = call_ai.call_args.args[0][1]["content"]
        self.assertIn("Do not invent statutes", system_prompt)
        self.assertIn("Australia", user_prompt)

    @patch("chatbot._ai_settings", return_value=("ollama", "", "", "model"))
    @patch("chatbot._call_ai", return_value="General guidance [D9].")
    def test_general_answer_removes_source_labels(self, _call_ai, _ai_settings):
        answer = generate_general_research_answer("Question?", "Australia")

        self.assertEqual(answer, "General guidance.")


if __name__ == "__main__":
    unittest.main()
