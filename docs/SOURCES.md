# Источники

| Источник | Для чего |
| --- | --- |
| [DEBUG.PKI в каталоге rk86.ru](https://rk86.ru/catalog#DEBUG.PKI) | сама программа |
| [Г. Штефан. Отладчик. «Радио» № 9, 1988](https://articles.rk86.ru/a/1988-09-otladchik/) | руководство и таблица кодов; построчные суммы сходятся, коды те же |
| [Г. Штефан. Драйвер оконного интерфейса. «Радио» № 3, 1990](https://articles.rk86.ru/a/1990-03-drayver-okonnogo-interfeysa/) | инициалы и город автора |
| [Указатель статей о Радио-86РК](https://ruecm.forum2x2.ru/t30-topic) | номера «Радио» с курсом ассемблера |
| [Монитор и программы каталога](https://github.com/begoon/rk86-js) | сравнение кода |
| [Сравнение DEBUG.PKI и DEBUG.RK](https://github.com/begoon/rk86-js/blob/master/research/DEBUG-comparison.md) | версия для «Партнёра» |
| [CP/M 2.2](http://www.cpm.z80.de/download/cpm22-b.zip) | DDT.COM для сравнения кода |
| [NDDT, SIG/M 165](https://discmaster.textfiles.com/view/15405/oakcpm.iso/sigm/vol165/nddt.asm) | как DDT ставит точки останова |
| [L. Stork. Try an 8080 Simulator. Microcomputing, сентябрь 1977](https://www.mark-ogden.uk/mirrors/www.cirsovius.de/CPM/Projekte/Artikel/Programm/Simulator/Simulator-en.html) | более ранний отладчик с буфером команды, есть [текст программы](https://www.mark-ogden.uk/mirrors/www.cirsovius.de/CPM/Projekte/Artikel/Programm/Simulator/Simulator-Figure2-en.html) |
| [Радио-86РК в Википедии](https://ru.wikipedia.org/wiki/Радио-86РК) | список отладчиков |

## Что не выяснено

- Была ли версия 1.0 и где она.
- Что значит DP.
- Кто сделал версию для «Партнёра».
- Учебная программа `TP *STF*`. Её упоминает тема
  [«Ассемблер Радио-86РК»](https://zx-pk.ru/threads/22785-assembler-radio-86rk.html)
  на zx-pk.ru, но сама тема мне не открылась, это известно только из выдачи
  поиска. Сравнение её кода с отладчиком могло бы многое прояснить.

## Как получен текст

Программа разобрана трассировкой от точек входа 6400, 6403 и 6406 и четырёх
подпрограмм `exit_...`, на которые процессор попадает через буфер. Имена меток
и комментарии не авторские: назначение определено чтением кода, статьёй
и запуском.
