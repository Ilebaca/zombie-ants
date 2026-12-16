import io
import tempfile
import unittest
from pathlib import Path
from PIL import Image
from optimize_images import RESOURCE_ORIGINALS, encode, optimise


class OptimiseImagesTest(unittest.TestCase):
    def test_webp_keeps_exact_alpha_and_dimensions(self):
        image = Image.new("RGBA", (256, 256))
        image.putdata([(x, y, (x + y) // 2, (x * y) % 256)
                       for y in range(256) for x in range(256)])
        stream = io.BytesIO()
        image.save(stream, "WEBP", lossless=True)
        source = stream.getvalue()
        output, size, _ = encode(source)
        with Image.open(io.BytesIO(output)) as decoded:
            self.assertEqual(size, image.size)
            self.assertEqual(decoded.size, image.size)
            self.assertEqual(decoded.convert("RGBA").getchannel("A").tobytes(),
                             image.getchannel("A").tobytes())
        self.assertLessEqual(len(output), len(source))

    def test_png_is_pixel_exact_and_smaller(self):
        image = Image.new("RGBA", (128, 128), (26, 64, 192, 128))
        stream = io.BytesIO()
        image.save(stream, "PNG", compress_level=0)
        output, _, _ = encode(stream.getvalue())
        self.assertLess(len(output), len(stream.getvalue()))
        with Image.open(io.BytesIO(output)) as decoded:
            self.assertEqual(decoded.convert("RGBA").tobytes(), image.tobytes())

    def test_colour_profile_survives_optimisation(self):
        image = Image.new("RGB", (128, 128), (24, 128, 192))
        stream = io.BytesIO()
        profile = b"Colour profile marker" * 20
        image.save(stream, "PNG", compress_level=0, icc_profile=profile)
        output, _, _ = encode(stream.getvalue())
        self.assertLess(len(output), len(stream.getvalue()))
        with Image.open(io.BytesIO(output)) as decoded:
            self.assertEqual(decoded.info["icc_profile"], profile)

    def test_animated_art_is_not_flattened(self):
        stream = io.BytesIO()
        Image.new("RGB", (32, 32), "red").save(
            stream, "WEBP", save_all=True,
            append_images=[Image.new("RGB", (32, 32), "blue")], duration=100, loop=0)
        source = stream.getvalue()
        self.assertEqual(encode(source)[0], source)

    def test_supplied_resource_pngs_survive_deployment_byte_for_byte(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            stream = io.BytesIO()
            image = Image.new("RGBA", (100, 100), (26, 64, 192, 128))
            image.save(stream, "PNG", compress_level=0, dpi=(144, 144))
            original = stream.getvalue()
            self.assertLess(len(encode(original)[0]), len(original))
            for name in RESOURCE_ORIGINALS:
                path = root / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(original)
            report = optimise([root / "src"], root / "report.json")
            # DERIVED, not typed out: this was a hard 6 and broke the deploy the day two
            # more resource paintings were supplied — a test about files surviving the
            # build, failing because it had counted them by hand.
            self.assertEqual(report["images"], len(RESOURCE_ORIGINALS))
            self.assertEqual(report["after"], report["before"])
            for name in RESOURCE_ORIGINALS:
                self.assertEqual((root / name).read_bytes(), original)

    def test_every_resource_png_in_the_repo_is_protected(self):
        """A PNG under hud/ or shelf/ that nobody listed is one the build recompresses.

        The count in the test above is derived from the set, so it can only say that the
        walk found what the test itself wrote — it cannot notice a painting added to the
        repo and left out of the set. This looks at the REPO: every resource PNG that
        actually exists has to be named, which is the mistake worth catching, because its
        symptom is a supplied original quietly losing its pixels in a deploy.
        """
        root = Path(__file__).resolve().parent.parent
        found = sorted(
            path.relative_to(root).as_posix()
            for folder in ("src/ui/hud", "src/ui/shelf")
            for path in (root / folder).glob("*.png"))
        self.assertTrue(found, "no resource PNGs found to check")
        self.assertEqual([f for f in found if f not in RESOURCE_ORIGINALS], [])

    def test_supplied_splash_survives_deployment_byte_for_byte(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            public = root / "public"
            public.mkdir()
            stream = io.BytesIO()
            Image.new("RGBA", (84, 187), (125, 0, 225, 255)).save(
                stream, "PNG", compress_level=0, dpi=(144, 144))
            original = stream.getvalue()
            self.assertLess(len(encode(original)[0]), len(original))
            splash = public / "splash.png"
            splash.write_bytes(original)
            report = optimise([public], root / "report.json")
            self.assertEqual(splash.read_bytes(), original)
            self.assertEqual(report["files"][0]["status"], "splash original: retained")

    def test_report_accounts_for_duplicates_and_untouched_files(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for name in ["first.png", "second.png"]:
                Image.new("RGBA", (32, 32), (1, 2, 3, 100)).save(
                    root / name, compress_level=0)
            (root / "untouched.txt").write_text("Keep me")
            report = optimise([root], root / "report.json")
            self.assertEqual(report["images"], 2)
            self.assertLess(report["after"], report["before"])
            self.assertEqual((root / "first.png").read_bytes(), (root / "second.png").read_bytes())
            self.assertEqual((root / "untouched.txt").read_text(), "Keep me")


if __name__ == "__main__":
    unittest.main()
