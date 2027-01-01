import unittest, sqlite3, sys
from unittest.mock import patch, MagicMock
from contextlib import closing
import hm_photos as hm

class ImportTests(unittest.TestCase):
    def test_categories(self):
        self.assertEqual(hm.describe('solid black jersey top with narrow shoulder straps')[:2],('上衣','黑色上衣'))
        self.assertEqual(hm.describe('melange dark grey trousers in sweatshirt fabric')[0],'下身')
        self.assertEqual(hm.describe('white leather trainers with laces')[0],'鞋子')
        self.assertIsNone(hm.describe('solid black tights with support'))
        self.assertIsNone(hm.describe('baby boots'))

    def test_resume(self):
        arrow,hub=MagicMock(),MagicMock()
        info=hub.HfApi.return_value.dataset_info.return_value
        info.siblings=[MagicMock(rfilename='data/one.parquet')]
        hub.try_to_load_from_cache.return_value=None
        parquet=arrow.parquet.ParquetFile.return_value
        captions=['blue shirt','green shorts','black sneakers']*31
        parquet.read.return_value.column.return_value.to_pylist.return_value=captions
        batch=MagicMock()
        rows=[dict(text=t,image={'bytes':str(i).encode()}) for i,t in enumerate(captions)]
        batch.to_pylist.return_value=[rows[0],rows[0],*rows]
        parquet.iter_batches.return_value=[batch]
        with patch.dict(sys.modules,{'huggingface_hub':hub,'pyarrow':arrow,'pyarrow.parquet':arrow.parquet}),closing(sqlite3.connect(':memory:')) as db:
            db.execute('CREATE TABLE products(slot,photo,model)')
            db.execute("INSERT INTO products VALUES(?,?,'model')",('上衣',b'0'))
            items=list(hm.embedded(90,db,'model',lambda b:b))
            self.assertEqual(len(items),89)
            self.assertEqual(len({i[0] for i in items}),89)
            self.assertNotIn(b'0',[i[-1] for i in items])
            self.assertEqual([sum(i[2]==s for i in items) for s in hm.GROUPS],[29,30,30])

if __name__=='__main__': unittest.main()
